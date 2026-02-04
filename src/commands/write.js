/**
 * Write commands - Create and update SHM documents
 * 
 * This is the heart of ion-hm - making it easy for AI agents to publish!
 */

import chalk from 'chalk';
import { readFileSync, existsSync } from 'fs';
import { createClient } from '../grpc-client.js';
import { DocumentBuilder, parseMarkdown } from '../document-builder.js';
import { parseHmUrl } from './read.js';

export function setupWriteCommands(program) {
  
  // Create a new document with simple text
  program
    .command('create <key-name> <title> [content...]')
    .description('Create a new document with a title and optional content')
    .option('-p, --path <path>', 'Path for the document (default: auto-generate from title)')
    .option('-a, --account <id>', 'Account ID (default: use key\'s account)')
    .action(async (keyName, title, content, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        
        // Get the account from the key
        const keysResult = await client.daemon.listKeys();
        const key = keysResult.keys?.find(k => k.name === keyName);
        if (!key) {
          console.error(chalk.red(`Key "${keyName}" not found. Run: ion-hm keys list`));
          process.exit(1);
        }
        
        const account = options.account || key.account_id;
        
        // Generate path from title if not provided (must start with /)
        const basePath = options.path || title.toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        const path = basePath.startsWith('/') ? basePath : '/' + basePath;
        
        // Build document
        const doc = new DocumentBuilder(title);
        
        // Add content as paragraph(s)
        const fullContent = content.join(' ');
        if (fullContent) {
          doc.paragraph(fullContent);
        }
        
        const changes = doc.buildChanges();
        
        // Create document
        const result = await client.documents.createDocumentChange({
          account,
          path,
          baseVersion: '', // New document
          changes,
          keyName,
        });
        
        console.log(chalk.green('✅ Document created!'));
        console.log(chalk.cyan(`📄 hm://${account}${path}`));
        console.log(chalk.gray(`Version: ${result.version}`));
        console.log(chalk.gray(`Genesis: ${result.genesis}`));
        
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Create document from markdown file
  program
    .command('create-from-md <key-name> <file>')
    .description('Create a document from a markdown file')
    .option('-p, --path <path>', 'Path for the document')
    .option('-a, --account <id>', 'Account ID')
    .action(async (keyName, file, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        if (!existsSync(file)) {
          console.error(chalk.red(`File not found: ${file}`));
          process.exit(1);
        }
        
        const markdown = readFileSync(file, 'utf-8');
        const doc = parseMarkdown(markdown);
        
        const client = await createClient(globalOpts.daemon);
        
        // Get account from key
        const keysResult = await client.daemon.listKeys();
        const key = keysResult.keys?.find(k => k.name === keyName);
        if (!key) {
          console.error(chalk.red(`Key "${keyName}" not found`));
          process.exit(1);
        }
        
        const account = options.account || key.account_id;
        
        // Generate path (must start with /)
        const docTitle = doc.metadata.name || 'untitled';
        const basePath = options.path || docTitle.toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        const path = basePath.startsWith('/') ? basePath : '/' + basePath;
        
        // Build changes from parsed doc
        const builder = new DocumentBuilder(doc.metadata.name || docTitle);
        
        // Copy metadata
        for (const [k, v] of Object.entries(doc.metadata)) {
          if (k !== 'name') builder.meta(k, v);
        }
        
        // Rebuild from content
        function addContent(nodes, builder) {
          for (const node of nodes) {
            const b = node.block;
            const attrs = b.attributes || {};
            
            if (b.type === 'Heading') {
              builder.heading(b.text, attrs.level || 1);
            } else if (b.type === 'Code') {
              builder.code(b.text, attrs.language || '');
            } else if (b.type === 'Paragraph') {
              if (attrs.childrenType === 'Ordered' && node.children) {
                builder.orderedList(node.children.map(c => c.block.text), b.text);
              } else if (attrs.childrenType === 'Unordered' && node.children) {
                builder.bulletList(node.children.map(c => c.block.text), b.text);
              } else if (attrs.childrenType === 'Blockquote' && node.children) {
                builder.blockquote(node.children.map(c => c.block.text));
              } else {
                builder.paragraph(b.text);
              }
            }
          }
        }
        
        if (doc.content) {
          addContent(doc.content, builder);
        }
        
        const changes = builder.buildChanges();
        
        const result = await client.documents.createDocumentChange({
          account,
          path,
          baseVersion: '',
          changes,
          keyName,
        });
        
        console.log(chalk.green('✅ Document created from markdown!'));
        console.log(chalk.cyan(`📄 hm://${account}${path}`));
        console.log(chalk.gray(`Version: ${result.version}`));
        
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Create document from JSON structure
  program
    .command('create-from-json <key-name> <file>')
    .description('Create a document from a JSON structure file')
    .option('-p, --path <path>', 'Path for the document')
    .option('-a, --account <id>', 'Account ID')
    .action(async (keyName, file, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        if (!existsSync(file)) {
          console.error(chalk.red(`File not found: ${file}`));
          process.exit(1);
        }
        
        const doc = JSON.parse(readFileSync(file, 'utf-8'));
        
        const client = await createClient(globalOpts.daemon);
        
        // Get account from key
        const keysResult = await client.daemon.listKeys();
        const key = keysResult.keys?.find(k => k.name === keyName);
        if (!key) {
          console.error(chalk.red(`Key "${keyName}" not found`));
          process.exit(1);
        }
        
        const account = options.account || key.account_id;
        
        // Build changes from JSON doc
        const changes = jsonDocToChanges(doc);
        
        // Generate path (must start with /)
        const docTitle = doc.metadata?.name || 'untitled';
        const basePath = options.path || docTitle.toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        const path = basePath.startsWith('/') ? basePath : '/' + basePath;
        
        const result = await client.documents.createDocumentChange({
          account,
          path,
          baseVersion: '',
          changes,
          keyName,
        });
        
        console.log(chalk.green('✅ Document created from JSON!'));
        console.log(chalk.cyan(`📄 hm://${account}${path}`));
        console.log(chalk.gray(`Version: ${result.version}`));
        
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Update an existing document
  program
    .command('update <key-name> <url>')
    .description('Update an existing document')
    .option('--title <title>', 'Set new title')
    .option('--add-block <text>', 'Add a paragraph at the end')
    .option('--add-heading <text>', 'Add a heading at the end')
    .option('--set-meta <key=value>', 'Set metadata key=value', collectKeyValue, {})
    .action(async (keyName, url, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const { account, path } = parseHmUrl(url);
        const client = await createClient(globalOpts.daemon);
        
        // Get current document
        const doc = await client.documents.getDocument(account, path);
        
        const changes = [];
        
        // Update title
        if (options.title) {
          changes.push({
            set_metadata: { key: 'name', value: options.title },
          });
        }
        
        // Set metadata
        for (const [k, v] of Object.entries(options.setMeta || {})) {
          changes.push({
            set_metadata: { key: k, value: v },
          });
        }
        
        // Add new block
        if (options.addBlock) {
          const blockId = Math.random().toString(36).slice(2, 14);
          
          // Find last top-level block
          const lastBlock = doc.content?.slice(-1)[0];
          
          changes.push({
            replace_block: {
              id: blockId,
              type: 'Paragraph',
              text: options.addBlock,
            },
          });
          
          changes.push({
            move_block: {
              block_id: blockId,
              parent: '',
              left_sibling: lastBlock?.block?.id || '',
            },
          });
        }
        
        // Add heading
        if (options.addHeading) {
          const blockId = Math.random().toString(36).slice(2, 14);
          const lastBlock = doc.content?.slice(-1)[0];
          
          changes.push({
            replace_block: {
              id: blockId,
              type: 'Heading',
              text: options.addHeading,
              attributes: { level: 2 },
            },
          });
          
          changes.push({
            move_block: {
              block_id: blockId,
              parent: '',
              left_sibling: lastBlock?.block?.id || '',
            },
          });
        }
        
        if (changes.length === 0) {
          console.log(chalk.yellow('No changes specified. Use --title, --add-block, --add-heading, or --set-meta'));
          return;
        }
        
        const result = await client.documents.createDocumentChange({
          account,
          path,
          baseVersion: doc.version,
          changes,
          keyName,
        });
        
        console.log(chalk.green('✅ Document updated!'));
        console.log(chalk.gray(`Version: ${result.version}`));
        
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Update home document / profile
  program
    .command('update-home <key-name>')
    .description('Update your home document')
    .option('--name <name>', 'Set display name')
    .option('--icon <url>', 'Set icon URL')
    .option('--bio <text>', 'Set bio/description')
    .action(async (keyName, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        
        // Get account from key
        const keysResult = await client.daemon.listKeys();
        const key = keysResult.keys?.find(k => k.name === keyName);
        if (!key) {
          console.error(chalk.red(`Key "${keyName}" not found`));
          process.exit(1);
        }
        
        const account = key.account_id;
        
        // Get current home doc
        let baseVersion = '';
        try {
          const doc = await client.documents.getDocument(account, '');
          baseVersion = doc.version;
        } catch (e) {
          // Home doc doesn't exist yet
        }
        
        const changes = [];
        
        if (options.name) {
          changes.push({ set_metadata: { key: 'name', value: options.name } });
        }
        if (options.icon) {
          changes.push({ set_metadata: { key: 'icon', value: options.icon } });
        }
        if (options.bio) {
          changes.push({ set_metadata: { key: 'description', value: options.bio } });
        }
        
        if (changes.length === 0) {
          console.log(chalk.yellow('No changes specified. Use --name, --icon, or --bio'));
          return;
        }
        
        const result = await client.documents.createDocumentChange({
          account,
          path: '',
          baseVersion,
          changes,
          keyName,
        });
        
        console.log(chalk.green('✅ Home document updated!'));
        console.log(chalk.cyan(`📄 hm://${account}`));
        
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Update document from JSON (replace all content)
  program
    .command('update-from-json <key-name> <file>')
    .description('Update a document with content from a JSON file (replaces all content)')
    .option('-u, --url <url>', 'Target hm:// URL to update')
    .action(async (keyName, file, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        if (!existsSync(file)) {
          console.error(chalk.red(`File not found: ${file}`));
          process.exit(1);
        }
        
        if (!options.url) {
          console.error(chalk.red('--url is required (e.g., --url hm://z6Mk.../path)'));
          process.exit(1);
        }
        
        const doc = JSON.parse(readFileSync(file, 'utf-8'));
        
        // Validate JSON has content
        if (!doc.content || doc.content.length === 0) {
          console.error(chalk.red('Error: JSON file has no content. This would wipe the document.'));
          console.error(chalk.yellow('If you only want to update metadata, use: ion-hm update --set-meta'));
          process.exit(1);
        }
        
        const { account, path } = parseHmUrl(options.url);
        
        const client = await createClient(globalOpts.daemon);
        
        // Get current document to get version and existing blocks
        let baseVersion = '';
        let existingBlocks = [];
        try {
          const existingDoc = await client.documents.getDocument(account, path);
          baseVersion = existingDoc.version;
          existingBlocks = flattenBlocks(existingDoc.content || []);
        } catch (e) {
          // Document doesn't exist - will create new
        }
        
        // Build changes
        const changes = [];
        
        // Add metadata
        if (doc.metadata) {
          for (const [k, v] of Object.entries(doc.metadata)) {
            changes.push({
              set_metadata: { key: k, value: String(v) },
            });
          }
        }
        
        // Add new content (only delete existing blocks if we have new content to add)
        if (doc.content && doc.content.length > 0) {
          // Delete all existing blocks first
          for (const blockId of existingBlocks) {
            changes.push({ delete_block: blockId });
          }
          assignBlockIds(doc.content);
          const nodes = flattenContentWithParent(doc.content);
          
          for (const { node, parent, leftSibling } of nodes) {
            const b = node.block;
            
            changes.push({
              replace_block: {
                id: b.id,
                type: b.type,
                text: b.text || '',
                link: b.link,
                attributes: b.attributes,
                annotations: b.annotations,
              },
            });
            
            changes.push({
              move_block: {
                block_id: b.id,
                parent: parent || '',
                left_sibling: leftSibling || '',
              },
            });
          }
        }
        
        const result = await client.documents.createDocumentChange({
          account,
          path,
          baseVersion,
          changes,
          keyName,
        });
        
        console.log(chalk.green('✅ Document updated from JSON!'));
        console.log(chalk.cyan(`📄 hm://${account}${path}`));
        console.log(chalk.gray(`Version: ${result.version}`));
        
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Delete document (create tombstone ref)
  program
    .command('delete <key-name> <url>')
    .description('Delete a document (creates tombstone)')
    .option('--confirm', 'Skip confirmation')
    .action(async (keyName, url, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        if (!options.confirm) {
          console.log(chalk.yellow('This will delete the document. Use --confirm to proceed.'));
          return;
        }
        
        const { account, path } = parseHmUrl(url);
        const client = await createClient(globalOpts.daemon);
        
        const result = await client.documents.createRef({
          account,
          path,
          target: { tombstone: {} },
          keyName,
        });
        
        console.log(chalk.green('✅ Document deleted (tombstone created)'));
        
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Quick note - super simple command
  program
    .command('note <key-name> <text...>')
    .description('Create a quick note (simple paragraph document)')
    .option('-t, --title <title>', 'Optional title (default: first few words)')
    .action(async (keyName, text, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const fullText = text.join(' ');
        const title = options.title || fullText.slice(0, 50).split(' ').slice(0, 5).join(' ') + '...';
        
        const client = await createClient(globalOpts.daemon);
        
        // Get account from key
        const keysResult = await client.daemon.listKeys();
        const key = keysResult.keys?.find(k => k.name === keyName);
        if (!key) {
          console.error(chalk.red(`Key "${keyName}" not found`));
          process.exit(1);
        }
        
        const account = key.account_id;
        
        // Create path from timestamp (must start with /)
        const now = new Date();
        const path = `/notes/${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}-${Date.now().toString(36)}`;
        
        const doc = new DocumentBuilder(title)
          .paragraph(fullText);
        
        const result = await client.documents.createDocumentChange({
          account,
          path,
          baseVersion: '',
          changes: doc.buildChanges(),
          keyName,
        });
        
        console.log(chalk.green('📝 Note created!'));
        console.log(chalk.cyan(`hm://${account}${path}`));
        
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });
}

/**
 * Convert JSON document structure to change operations
 */
function jsonDocToChanges(doc) {
  const changes = [];
  
  // Metadata
  if (doc.metadata) {
    for (const [k, v] of Object.entries(doc.metadata)) {
      changes.push({
        set_metadata: { key: k, value: String(v) },
      });
    }
  }
  
  // Content - auto-generate IDs if missing
  if (doc.content) {
    assignBlockIds(doc.content);
    const nodes = flattenContentWithParent(doc.content);
    
    for (const { node, parent, leftSibling } of nodes) {
      const b = node.block;
      
      changes.push({
        replace_block: {
          id: b.id,
          type: b.type,
          text: b.text || '',
          link: b.link,
          attributes: b.attributes,
          annotations: b.annotations,
        },
      });
      
      changes.push({
        move_block: {
          block_id: b.id,
          parent: parent || '',
          left_sibling: leftSibling || '',
        },
      });
    }
  }
  
  return changes;
}

// Auto-generate block IDs if missing
function assignBlockIds(content) {
  for (const node of content) {
    if (!node.block.id) {
      node.block.id = Math.random().toString(36).slice(2, 10);
    }
    if (node.children && node.children.length > 0) {
      assignBlockIds(node.children);
    }
  }
}

// Flatten all block IDs from content tree
function flattenBlocks(content) {
  const ids = [];
  for (const node of content) {
    if (node.block?.id) {
      ids.push(node.block.id);
    }
    if (node.children && node.children.length > 0) {
      ids.push(...flattenBlocks(node.children));
    }
  }
  return ids;
}

function flattenContentWithParent(content, parentId = null) {
  const result = [];
  let prevId = null;
  
  for (const node of content) {
    result.push({
      node,
      parent: parentId,
      leftSibling: prevId,
    });
    prevId = node.block.id;
    
    if (node.children && node.children.length > 0) {
      result.push(...flattenContentWithParent(node.children, node.block.id));
    }
  }
  
  return result;
}

function collectKeyValue(val, acc) {
  const [k, v] = val.split('=');
  acc[k] = v;
  return acc;
}

export { jsonDocToChanges };
