/**
 * Read commands - Fetch and view SHM content
 */

import chalk from 'chalk';
import { createClient } from '../grpc-client.js';

/**
 * Parse hm:// URL into account, path, version, and block reference
 * Supports:
 *   - hm://z6Mk.../path
 *   - hm://z6Mk.../path?v=bafy... (version pinning)
 *   - hm://z6Mk.../path#blockId (block reference)
 *   - hm://z6Mk.../path?v=bafy...#blockId (both)
 */
function parseHmUrl(url) {
  // hm://z6Mk.../path/to/doc or just z6Mk.../path
  let cleaned = url.replace(/^hm:\/\//, '');
  
  // Extract block reference (fragment)
  let blockRef = null;
  const hashIdx = cleaned.indexOf('#');
  if (hashIdx !== -1) {
    blockRef = cleaned.slice(hashIdx + 1);
    cleaned = cleaned.slice(0, hashIdx);
  }
  
  // Extract version from query params
  let version = null;
  const queryIdx = cleaned.indexOf('?');
  if (queryIdx !== -1) {
    const queryStr = cleaned.slice(queryIdx + 1);
    cleaned = cleaned.slice(0, queryIdx);
    const params = new URLSearchParams(queryStr);
    version = params.get('v') || params.get('version');
  }
  
  const parts = cleaned.split('/');
  const account = parts[0];
  // Path must start with / according to the API, empty path is root
  const pathParts = parts.slice(1).filter(p => p);
  const path = pathParts.length > 0 ? '/' + pathParts.join('/') : '';
  return { account, path, version, blockRef };
}

/**
 * Build full hm:// URL from components
 */
function buildHmUrl(account, path, version = null, blockRef = null) {
  let url = `hm://${account}${path || ''}`;
  if (version) {
    url += `?v=${version}`;
  }
  if (blockRef) {
    url += `#${blockRef}`;
  }
  return url;
}

/**
 * Find a block by ID in document content (recursive)
 */
function findBlockById(nodes, blockId) {
  for (const node of nodes) {
    if (node.block?.id === blockId) {
      return node;
    }
    if (node.children?.length > 0) {
      const found = findBlockById(node.children, blockId);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Resolve an embed block by fetching the linked document
 * Returns the resolved content or error message
 */
async function resolveEmbed(client, link, options = {}) {
  const { depth = 0, maxDepth = 3, cache = new Map() } = options;
  
  // Prevent infinite recursion
  if (depth >= maxDepth) {
    return { error: 'Max embed depth reached', link };
  }
  
  // Check cache to avoid refetching
  if (cache.has(link)) {
    return cache.get(link);
  }
  
  try {
    const { account, path, version, blockRef } = parseHmUrl(link);
    const doc = await client.documents.getDocument(account, path, version || '');
    
    let title = doc.metadata?.name || 'Untitled';
    let content = doc.content || [];
    
    // If block ref specified, extract only that block
    if (blockRef && content.length > 0) {
      const block = findBlockById(content, blockRef);
      if (block) {
        content = [block];
        title = `${title} (block)`;
      } else {
        return { error: `Block #${blockRef} not found`, link };
      }
    }
    
    const result = {
      title,
      content,
      account,
      path,
      version: doc.version,
      link,
    };
    
    cache.set(link, result);
    return result;
  } catch (error) {
    const errorResult = { error: error.message, link };
    cache.set(link, errorResult);
    return errorResult;
  }
}

/**
 * Resolve a query block by listing matching documents
 */
async function resolveQuery(client, query, account, options = {}) {
  const { cache = new Map() } = options;
  const cacheKey = `query:${account}:${JSON.stringify(query)}`;
  
  if (cache.has(cacheKey)) {
    return cache.get(cacheKey);
  }
  
  try {
    // Extract query parameters
    const { includes = [], sort = [], limit = 10, mode = 'Content' } = query;
    
    // For now, use ListDirectory to find documents
    // Filter based on includes (path patterns)
    let directoryPath = '';
    let recursive = true;
    
    // If includes has path filters, use the first one as the base
    for (const include of includes) {
      if (include.path) {
        directoryPath = include.path;
        break;
      }
    }
    
    const result = await client.documents.listDirectory(account, directoryPath, recursive);
    let documents = result.documents || [];
    
    // Apply includes filter (basic path matching)
    if (includes.length > 0) {
      documents = documents.filter(doc => {
        return includes.some(inc => {
          if (inc.path && doc.path) {
            // Simple prefix matching
            return doc.path.startsWith(inc.path) || inc.path === '*';
          }
          return true;
        });
      });
    }
    
    // Apply sort
    if (sort.length > 0) {
      for (const sortRule of sort) {
        const field = sortRule.attribute || 'update_time';
        const desc = sortRule.descending !== false;
        
        documents.sort((a, b) => {
          let valA, valB;
          
          if (field === 'update_time' || field === 'updateTime') {
            valA = a.update_time || a.updateTime || '';
            valB = b.update_time || b.updateTime || '';
          } else if (field === 'create_time' || field === 'createTime') {
            valA = a.create_time || a.createTime || '';
            valB = b.create_time || b.createTime || '';
          } else if (field === 'name') {
            valA = a.metadata?.name || '';
            valB = b.metadata?.name || '';
          } else {
            valA = a[field] || '';
            valB = b[field] || '';
          }
          
          const cmp = valA < valB ? -1 : valA > valB ? 1 : 0;
          return desc ? -cmp : cmp;
        });
      }
    }
    
    // Apply limit
    if (limit && limit > 0) {
      documents = documents.slice(0, limit);
    }
    
    const queryResult = { documents, mode, query };
    cache.set(cacheKey, queryResult);
    return queryResult;
  } catch (error) {
    const errorResult = { error: error.message, documents: [] };
    cache.set(cacheKey, errorResult);
    return errorResult;
  }
}

/**
 * Process inline annotations in text, resolving embeds
 */
function processInlineAnnotations(text, annotations, resolvedEmbeds = new Map()) {
  if (!annotations || annotations.length === 0) {
    return text;
  }
  
  // Sort annotations by start position (descending) to process from end
  const sortedAnnotations = [...annotations].sort((a, b) => {
    const startA = a.starts?.[0] ?? 0;
    const startB = b.starts?.[0] ?? 0;
    return startB - startA;
  });
  
  let result = text;
  
  for (const ann of sortedAnnotations) {
    const start = ann.starts?.[0] ?? 0;
    const end = ann.ends?.[0] ?? start + 1;
    const annotatedText = result.slice(start, end);
    
    if (ann.type === 'Embed' && ann.link) {
      // Replace with resolved embed or link
      const resolved = resolvedEmbeds.get(ann.link);
      if (resolved && !resolved.error) {
        result = result.slice(0, start) + 
          `[${annotatedText}](${ann.link} "${resolved.title}")` + 
          result.slice(end);
      } else {
        // Keep as simple link
        result = result.slice(0, start) + 
          `[${annotatedText}](${ann.link})` + 
          result.slice(end);
      }
    } else if (ann.type === 'Link' && ann.url) {
      result = result.slice(0, start) + 
        `[${annotatedText}](${ann.url})` + 
        result.slice(end);
    }
    // Other annotation types (Bold, Italic, etc.) are handled elsewhere
  }
  
  return result;
}

/**
 * Format document for display (sync version)
 */
function formatDocument(doc, options = {}) {
  if (options.json) {
    return JSON.stringify(doc, null, 2);
  }
  
  if (options.md) {
    return documentToMarkdown(doc);
  }
  
  // Pretty print
  let output = '';
  output += chalk.cyan(`📄 ${doc.metadata?.name || 'Untitled'}\n`);
  output += chalk.gray(`Account: ${doc.account}\n`);
  if (doc.path) output += chalk.gray(`Path: /${doc.path}\n`);
  output += chalk.gray(`Version: ${doc.version}\n`);
  output += chalk.gray(`Genesis: ${doc.genesis}\n`);
  output += '\n';
  
  // Render content
  if (doc.content) {
    output += renderContent(doc.content, 0);
  }
  
  return output;
}

/**
 * Format document for display with embed resolution (async version)
 */
async function formatDocumentWithEmbeds(doc, client, options = {}) {
  if (options.json) {
    return JSON.stringify(doc, null, 2);
  }
  
  if (options.md) {
    return await documentToMarkdownWithEmbeds(doc, client, options);
  }
  
  // Pretty print (sync - no embed resolution for terminal display)
  return formatDocument(doc, options);
}

/**
 * Render content blocks recursively
 */
function renderContent(nodes, depth = 0) {
  let output = '';
  const indent = '  '.repeat(depth);
  
  for (const node of nodes) {
    const b = node.block;
    const type = b.type;
    const text = b.text || '';
    const attrs = b.attributes || {};
    
    switch (type) {
      case 'Heading':
        const level = attrs.level || 1;
        output += indent + chalk.bold('#'.repeat(level) + ' ' + text) + '\n';
        break;
      case 'Paragraph':
        if (attrs.childrenType) {
          output += indent + text + '\n';
        } else {
          output += indent + text + '\n';
        }
        break;
      case 'Code':
        output += indent + chalk.gray('```' + (attrs.language || '')) + '\n';
        output += text.split('\n').map(l => indent + chalk.yellow(l)).join('\n') + '\n';
        output += indent + chalk.gray('```') + '\n';
        break;
      case 'Image':
        output += indent + chalk.blue(`[Image: ${attrs.name || attrs.url}]`) + '\n';
        break;
      case 'Embed':
        output += indent + chalk.magenta(`[Embed: ${attrs.ref}]`) + '\n';
        break;
      default:
        output += indent + chalk.gray(`[${type}] `) + text + '\n';
    }
    
    // Render children with list markers if applicable
    if (node.children && node.children.length > 0) {
      const childrenType = attrs.childrenType;
      let idx = 1;
      for (const child of node.children) {
        let marker = '';
        if (childrenType === 'Ordered') {
          marker = `${idx}. `;
          idx++;
        } else if (childrenType === 'Unordered') {
          marker = '• ';
        } else if (childrenType === 'Blockquote') {
          marker = '> ';
        }
        
        // Add marker to child text
        const childCopy = { ...child, block: { ...child.block } };
        if (marker && childCopy.block.text) {
          childCopy.block.text = marker + childCopy.block.text;
        }
        
        output += renderContent([childCopy], depth + 1);
      }
    }
    
    output += '\n';
  }
  
  return output;
}

/**
 * Convert document to markdown (sync version - no embed resolution)
 */
function documentToMarkdown(doc) {
  let md = '';
  
  // Frontmatter
  if (doc.metadata) {
    md += '---\n';
    for (const [k, v] of Object.entries(doc.metadata)) {
      md += `${k}: "${v}"\n`;
    }
    md += '---\n\n';
  }
  
  if (doc.content) {
    md += contentToMarkdown(doc.content);
  }
  
  return md;
}

/**
 * Convert document to markdown with embed/query resolution (async)
 */
async function documentToMarkdownWithEmbeds(doc, client, options = {}) {
  const { maxDepth = 3, cache = new Map() } = options;
  let md = '';
  
  // Frontmatter
  if (doc.metadata) {
    md += '---\n';
    for (const [k, v] of Object.entries(doc.metadata)) {
      md += `${k}: "${v}"\n`;
    }
    md += '---\n\n';
  }
  
  if (doc.content) {
    md += await contentToMarkdownWithEmbeds(doc.content, client, {
      ...options,
      depth: 0,
      maxDepth,
      cache,
      account: doc.account,
    });
  }
  
  return md;
}

function contentToMarkdown(nodes, listType = null) {
  let md = '';
  let listIdx = 1;
  
  for (const node of nodes) {
    const b = node.block;
    const type = b.type;
    const text = b.text || '';
    const attrs = b.attributes || {};
    
    // Handle list markers
    let prefix = '';
    if (listType === 'Ordered') {
      prefix = `${listIdx}. `;
      listIdx++;
    } else if (listType === 'Unordered') {
      prefix = '- ';
    } else if (listType === 'Blockquote') {
      prefix = '> ';
    }
    
    switch (type) {
      case 'Heading':
        md += '#'.repeat(attrs.level || 1) + ' ' + text + '\n\n';
        break;
      case 'Paragraph':
        md += prefix + text + '\n';
        if (node.children && node.children.length > 0) {
          md += contentToMarkdown(node.children, attrs.childrenType);
        }
        md += '\n';
        break;
      case 'Code':
        md += '```' + (attrs.language || '') + '\n' + text + '\n```\n\n';
        break;
      case 'Image':
        md += `![${attrs.name || ''}](${attrs.url || ''})\n\n`;
        break;
      case 'Embed':
        md += `[${attrs.ref}](${attrs.ref})\n\n`;
        break;
      default:
        md += text + '\n\n';
    }
    
    // Non-list children
    if (!attrs.childrenType && node.children && node.children.length > 0) {
      md += contentToMarkdown(node.children);
    }
  }
  
  return md;
}

/**
 * Convert content to markdown with embed/query resolution (async)
 */
async function contentToMarkdownWithEmbeds(nodes, client, options = {}) {
  const { 
    listType = null, 
    depth = 0, 
    maxDepth = 3, 
    cache = new Map(),
    account = null,
    indent = ''
  } = options;
  
  let md = '';
  let listIdx = 1;
  
  for (const node of nodes) {
    const b = node.block;
    const type = b.type;
    let text = b.text || '';
    const attrs = b.attributes || {};
    const annotations = b.annotations || [];
    
    // Process inline annotations (including inline embeds)
    if (annotations.length > 0) {
      // Collect inline embed links
      const inlineEmbedLinks = annotations
        .filter(a => a.type === 'Embed' && a.link)
        .map(a => a.link);
      
      // Pre-resolve inline embeds
      const resolvedEmbeds = new Map();
      for (const link of inlineEmbedLinks) {
        if (!resolvedEmbeds.has(link)) {
          const resolved = await resolveEmbed(client, link, { depth, maxDepth, cache });
          resolvedEmbeds.set(link, resolved);
        }
      }
      
      text = processInlineAnnotations(text, annotations, resolvedEmbeds);
    }
    
    // Handle list markers
    let prefix = '';
    if (listType === 'Ordered') {
      prefix = `${listIdx}. `;
      listIdx++;
    } else if (listType === 'Unordered') {
      prefix = '- ';
    } else if (listType === 'Blockquote') {
      prefix = '> ';
    }
    
    switch (type) {
      case 'Heading':
        md += indent + '#'.repeat(attrs.level || 1) + ' ' + text + '\n\n';
        break;
        
      case 'Paragraph':
        md += indent + prefix + text + '\n';
        if (node.children && node.children.length > 0) {
          md += await contentToMarkdownWithEmbeds(node.children, client, {
            ...options,
            listType: attrs.childrenType,
            indent: indent + '  ',
          });
        }
        md += '\n';
        break;
        
      case 'Code':
        md += indent + '```' + (attrs.language || '') + '\n';
        md += text.split('\n').map(l => indent + l).join('\n') + '\n';
        md += indent + '```\n\n';
        break;
        
      case 'Image':
        md += indent + `![${attrs.name || ''}](${attrs.url || ''})\n\n`;
        break;
        
      case 'Embed': {
        // Resolve embed block
        const link = b.link || attrs.ref || attrs.url;
        if (link) {
          const resolved = await resolveEmbed(client, link, { depth, maxDepth, cache });
          const view = attrs.view || 'Card';
          
          if (resolved.error) {
            md += indent + `> ⚠️ **Embed Error:** ${resolved.error}\n`;
            md += indent + `> Link: ${link}\n\n`;
          } else {
            md += indent + `> **Embedded from [${resolved.title}](${link})**\n`;
            md += indent + `>\n`;
            
            // Render embedded content as blockquote
            if (resolved.content && resolved.content.length > 0) {
              const embeddedMd = await contentToMarkdownWithEmbeds(resolved.content, client, {
                ...options,
                depth: depth + 1,
                indent: indent + '> ',
              });
              md += embeddedMd;
            }
            
            md += '\n';
          }
        } else {
          md += indent + `<!-- Embed block with no link -->\n\n`;
        }
        break;
      }
        
      case 'Query': {
        // Resolve query block
        const query = attrs.query;
        if (query && account) {
          const resolved = await resolveQuery(client, query, account, { cache });
          
          if (resolved.error) {
            md += indent + `> ⚠️ **Query Error:** ${resolved.error}\n\n`;
          } else {
            md += indent + `<!-- Query: ${JSON.stringify(query)} -->\n\n`;
            
            if (resolved.documents.length === 0) {
              md += indent + `*No matching documents*\n\n`;
            } else {
              for (const doc of resolved.documents) {
                const title = doc.metadata?.name || 'Untitled';
                const docUrl = buildHmUrl(doc.account || account, doc.path ? `/${doc.path}` : '');
                
                if (resolved.mode === 'Content') {
                  // Fetch full content and inline it
                  try {
                    const fullDoc = await client.documents.getDocument(
                      doc.account || account, 
                      doc.path ? `/${doc.path}` : ''
                    );
                    md += indent + `### [${title}](${docUrl})\n\n`;
                    if (fullDoc.content && fullDoc.content.length > 0) {
                      md += await contentToMarkdownWithEmbeds(fullDoc.content, client, {
                        ...options,
                        depth: depth + 1,
                        indent: indent,
                      });
                    }
                    md += '\n---\n\n';
                  } catch (e) {
                    md += indent + `- [${title}](${docUrl}) *(error: ${e.message})*\n`;
                  }
                } else {
                  // Card/List mode - just show link
                  md += indent + `- [${title}](${docUrl})\n`;
                }
              }
              md += '\n';
            }
          }
        } else {
          md += indent + `<!-- Query block with no query or missing account -->\n\n`;
        }
        break;
      }
        
      case 'Math':
        // Math blocks - render as LaTeX
        if (attrs.display === 'block') {
          md += indent + '$$\n' + text + '\n$$\n\n';
        } else {
          md += indent + `$${text}$\n\n`;
        }
        break;
        
      case 'Video':
        md += indent + `[Video: ${attrs.name || attrs.url || ''}](${attrs.url || ''})\n\n`;
        break;
        
      case 'File':
        md += indent + `[File: ${attrs.name || ''}](${attrs.url || ''})\n\n`;
        break;
        
      case 'Web':
        md += indent + `[Web Embed: ${attrs.url || ''}](${attrs.url || ''})\n\n`;
        break;
        
      case 'Button':
        md += indent + `[${attrs.name || text || 'Button'}](${attrs.url || '#'})\n\n`;
        break;
        
      case 'Nostr':
        md += indent + `[Nostr: ${attrs.url || ''}](${attrs.url || ''})\n\n`;
        break;
        
      default:
        if (text) {
          md += indent + prefix + text + '\n\n';
        }
    }
    
    // Non-list children (except for Paragraph which handles its own)
    if (type !== 'Paragraph' && !attrs.childrenType && node.children && node.children.length > 0) {
      md += await contentToMarkdownWithEmbeds(node.children, client, {
        ...options,
        indent,
      });
    }
  }
  
  return md;
}

export function setupReadCommands(program) {
  // Get document
  program
    .command('get <url>')
    .description('Fetch a document by hm:// URL')
    .option('--md', 'Output as markdown (resolves embeds and queries)')
    .option('--no-resolve', 'Skip resolving embeds and queries in markdown')
    .option('--version <v>', 'Specific version to fetch')
    .option('--max-depth <n>', 'Max embed recursion depth (default: 3)', parseInt)
    .action(async (url, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const { account, path, version: urlVersion, blockRef } = parseHmUrl(url);
        const client = await createClient(globalOpts.daemon);
        
        // Use version from options or URL query param
        const version = options.version || urlVersion || '';
        const doc = await client.documents.getDocument(account, path, version);
        
        // If markdown output with embed resolution
        if (options.md && options.resolve !== false) {
          const output = await formatDocumentWithEmbeds(doc, client, {
            ...options,
            json: globalOpts.json,
            maxDepth: options.maxDepth || 3,
          });
          console.log(output);
        } else {
          console.log(formatDocument(doc, { ...options, json: globalOpts.json }));
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Get document info (lightweight)
  program
    .command('info <url>')
    .description('Get document metadata (lightweight)')
    .action(async (url, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const { account, path } = parseHmUrl(url);
        const client = await createClient(globalOpts.daemon);
        
        const info = await client.documents.getDocumentInfo(account, path);
        
        if (globalOpts.json) {
          console.log(JSON.stringify(info, null, 2));
        } else {
          console.log(chalk.cyan(`📄 ${info.metadata?.name || 'Untitled'}`));
          console.log(chalk.gray(`Account: ${info.account}`));
          console.log(chalk.gray(`Path: /${info.path || ''}`));
          console.log(chalk.gray(`Version: ${info.version}`));
          console.log(chalk.gray(`Genesis: ${info.genesis}`));
          console.log(chalk.gray(`Authors: ${info.authors?.join(', ')}`));
          console.log(chalk.gray(`Created: ${info.create_time}`));
          console.log(chalk.gray(`Updated: ${info.update_time}`));
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // List documents
  program
    .command('list <account>')
    .description('List documents in an account')
    .option('-p, --path <path>', 'Directory path')
    .option('-r, --recursive', 'List recursively')
    .action(async (account, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        const result = await client.documents.listDirectory(
          account,
          options.path || '',
          options.recursive
        );
        
        if (globalOpts.json) {
          console.log(JSON.stringify(result, null, 2));
        } else {
          console.log(chalk.cyan(`📂 Documents in ${account}`));
          console.log();
          
          for (const doc of result.documents || []) {
            const icon = doc.path ? '📄' : '🏠';
            console.log(`${icon} ${chalk.bold(doc.metadata?.name || 'Untitled')}`);
            console.log(chalk.gray(`   /${doc.path || ''}`));
          }
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // List accounts
  program
    .command('accounts')
    .description('List known accounts')
    .action(async (options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        const result = await client.documents.listAccounts();
        
        if (globalOpts.json) {
          console.log(JSON.stringify(result, null, 2));
        } else {
          console.log(chalk.cyan(`👤 Known Accounts`));
          console.log();
          
          for (const acc of result.accounts || []) {
            console.log(chalk.bold(acc.profile?.name || acc.id));
            console.log(chalk.gray(`   ${acc.id}`));
            if (acc.profile?.description) {
              console.log(chalk.gray(`   ${acc.profile.description}`));
            }
          }
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Get single account
  program
    .command('account <id>')
    .description('Get account details')
    .action(async (id, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        const acc = await client.documents.getAccount(id);
        
        if (globalOpts.json) {
          console.log(JSON.stringify(acc, null, 2));
        } else {
          console.log(chalk.cyan(`👤 ${acc.profile?.name || 'Unknown'}`));
          console.log(chalk.gray(`ID: ${acc.id}`));
          if (acc.profile?.icon) console.log(chalk.gray(`Icon: ${acc.profile.icon}`));
          if (acc.profile?.description) console.log(chalk.gray(`Bio: ${acc.profile.description}`));
          if (acc.is_subscribed) console.log(chalk.green('✓ Subscribed'));
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Document history
  program
    .command('history <url>')
    .description('Show document change history')
    .action(async (url, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const { account, path } = parseHmUrl(url);
        const client = await createClient(globalOpts.daemon);
        
        // First get current version
        const info = await client.documents.getDocumentInfo(account, path);
        const result = await client.documents.listDocumentChanges(account, path, info.version);
        
        if (globalOpts.json) {
          console.log(JSON.stringify(result, null, 2));
        } else {
          console.log(chalk.cyan(`📜 Change History`));
          console.log();
          
          for (const change of result.changes || []) {
            console.log(chalk.yellow(change.id.slice(0, 20) + '...'));
            console.log(chalk.gray(`   Author: ${change.author}`));
            console.log(chalk.gray(`   Time: ${change.create_time}`));
            if (change.deps?.length > 0) {
              console.log(chalk.gray(`   Deps: ${change.deps.length}`));
            }
          }
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });
}

export { 
  parseHmUrl, 
  buildHmUrl,
  formatDocument, 
  formatDocumentWithEmbeds,
  documentToMarkdown,
  documentToMarkdownWithEmbeds,
  resolveEmbed,
  resolveQuery,
  findBlockById,
  processInlineAnnotations,
};
