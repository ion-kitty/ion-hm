/**
 * Read commands - Fetch and view SHM content
 */

import chalk from 'chalk';
import { createClient } from '../grpc-client.js';

/**
 * Parse hm:// URL into account and path
 */
function parseHmUrl(url) {
  // hm://z6Mk.../path/to/doc or just z6Mk.../path
  let cleaned = url.replace(/^hm:\/\//, '');
  const parts = cleaned.split('/');
  const account = parts[0];
  // Path must start with / according to the API, empty path is root
  const pathParts = parts.slice(1).filter(p => p);
  const path = pathParts.length > 0 ? '/' + pathParts.join('/') : '';
  return { account, path };
}

/**
 * Format document for display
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
 * Convert document to markdown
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

export function setupReadCommands(program) {
  // Get document
  program
    .command('get <url>')
    .description('Fetch a document by hm:// URL')
    .option('--md', 'Output as markdown')
    .option('--version <v>', 'Specific version to fetch')
    .action(async (url, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const { account, path } = parseHmUrl(url);
        const client = await createClient(globalOpts.daemon);
        
        const doc = await client.documents.getDocument(account, path, options.version);
        console.log(formatDocument(doc, { ...options, json: globalOpts.json }));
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

export { parseHmUrl, formatDocument, documentToMarkdown };
