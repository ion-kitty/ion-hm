/**
 * Refs commands - branching, redirects, and aliases
 * 
 * CreateRef enables git-like document forking:
 * - Branch: Create your own editable copy of someone's document
 * - Redirect: Point a path to another document
 * - Tombstone: Mark a document as deleted
 */

import chalk from 'chalk';
import { createClient } from '../grpc-client.js';
import { parseHmUrl } from './read.js';

export function registerRefsCommands(program) {
  
  // ============== BRANCH ==============
  program
    .command('branch')
    .description('Branch (fork) a document - create your own editable copy')
    .argument('<key-name>', 'Signing key name')
    .argument('<source-url>', 'Source document URL (hm://...)')
    .argument('<dest-path>', 'Destination path in your account')
    .option('-v, --version <version>', 'Branch from specific version')
    .action(async (keyName, sourceUrl, destPath, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        
        // Parse source URL
        const parsed = parseHmUrl(sourceUrl);
        if (!parsed) {
          throw new Error(`Invalid hm:// URL: ${sourceUrl}`);
        }
        
        // Get my account from the key
        const keysResult = await client.daemon.listKeys();
        const key = keysResult.keys?.find(k => k.name === keyName);
        if (!key) {
          throw new Error(`Key not found: ${keyName}. Use: ion-hm keys list`);
        }
        
        // Get the source document to find its version
        const doc = await client.documents.getDocument(parsed.account, parsed.path || '');
        if (!doc) {
          throw new Error(`Source document not found: ${sourceUrl}`);
        }
        
        // Create the ref pointing to that version
        const result = await client.documents.createRef({
          account: key.accountId,
          path: destPath,
          keyName: keyName,
          target: {
            version: {
              genesis: doc.genesis || doc.account,
              version: options.version || doc.version
            }
          }
        });
        
        if (globalOpts.json) {
          console.log(JSON.stringify(result, null, 2));
        } else {
          const sourcePath = parsed.path ? parsed.path.replace(/^\//, '') : '(home)';
          const destDisplay = destPath.replace(/^\//, '');
          console.log(chalk.green('🌿 Document branched successfully!\n'));
          console.log(`Source: ${chalk.cyan(`hm://${parsed.account}/${sourcePath}`)}`);
          console.log(`Branch: ${chalk.cyan(`hm://${key.accountId}/${destDisplay}`)}`);
          console.log(`Version: ${chalk.gray((options.version || doc.version)?.slice(0, 16) + '...')}`);
          console.log(chalk.gray('\nYou can now edit your branch independently.'));
          console.log(chalk.gray('Attribution to the original is preserved.'));
        }
      } catch (error) {
        console.error(chalk.red('Error branching document:'), error.message);
        process.exit(1);
      }
    });

  // ============== REDIRECT ==============
  program
    .command('redirect')
    .description('Create a redirect from one path to another document')
    .argument('<key-name>', 'Signing key name')
    .argument('<from-path>', 'Path in your account to redirect from')
    .argument('<to-url>', 'Destination document URL (hm://...)')
    .option('--republish', 'Republish the target content under your account')
    .action(async (keyName, fromPath, toUrl, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        
        // Parse destination URL
        const parsed = parseHmUrl(toUrl);
        if (!parsed) {
          throw new Error(`Invalid hm:// URL: ${toUrl}`);
        }
        
        // Get my account from the key
        const keysResult = await client.daemon.listKeys();
        const key = keysResult.keys?.find(k => k.name === keyName);
        if (!key) {
          throw new Error(`Key not found: ${keyName}. Use: ion-hm keys list`);
        }
        
        const result = await client.documents.createRef({
          account: key.accountId,
          path: fromPath,
          keyName: keyName,
          target: {
            redirect: {
              account: parsed.account,
              path: parsed.path || '',
              republish: options.republish || false
            }
          }
        });
        
        if (globalOpts.json) {
          console.log(JSON.stringify(result, null, 2));
        } else {
          console.log(chalk.green('↪️  Redirect created!\n'));
          console.log(`From: ${chalk.cyan(`hm://${key.accountId}/${fromPath}`)}`);
          console.log(`To:   ${chalk.cyan(toUrl)}`);
          if (options.republish) {
            console.log(chalk.gray('(republishing enabled)'));
          }
        }
      } catch (error) {
        console.error(chalk.red('Error creating redirect:'), error.message);
        process.exit(1);
      }
    });

  // ============== REF INFO ==============
  program
    .command('ref-info')
    .description('Get information about a ref')
    .argument('<ref-id>', 'Ref ID')
    .action(async (refId, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        const ref = await client.documents.getRef(refId);
        
        if (globalOpts.json) {
          console.log(JSON.stringify(ref, null, 2));
        } else {
          console.log(chalk.cyan('📌 Ref Info\n'));
          console.log(`ID: ${ref.id}`);
          console.log(`Account: ${ref.account}`);
          console.log(`Path: ${ref.path || '(home)'}`);
          console.log(`Signer: ${ref.signer}`);
          
          if (ref.target?.version) {
            console.log(chalk.yellow('\nType: Branch (version ref)'));
            console.log(`Genesis: ${ref.target.version.genesis}`);
            console.log(`Version: ${ref.target.version.version}`);
          } else if (ref.target?.redirect) {
            console.log(chalk.yellow('\nType: Redirect'));
            console.log(`Target: hm://${ref.target.redirect.account}/${ref.target.redirect.path || ''}`);
            console.log(`Republish: ${ref.target.redirect.republish}`);
          } else if (ref.target?.tombstone) {
            console.log(chalk.red('\nType: Tombstone (deleted)'));
          }
        }
      } catch (error) {
        console.error(chalk.red('Error getting ref:'), error.message);
        process.exit(1);
      }
    });
}
