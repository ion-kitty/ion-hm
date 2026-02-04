/**
 * Contacts and Subscriptions commands - Web of Trust
 */

import chalk from 'chalk';
import { createClient } from '../grpc-client.js';

export function setupContactsCommands(program) {
  // ============== CONTACTS ==============
  
  // List contacts
  program
    .command('contacts')
    .description('List your contacts (web of trust)')
    .argument('[account]', 'Account ID (uses first key if not specified)')
    .action(async (account, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        
        // Get account if not specified
        if (!account) {
          const keys = await client.daemon.listKeys();
          if (!keys.keys || keys.keys.length === 0) {
            console.error(chalk.red('No signing keys found. Create one with: ion-hm keys generate <name>'));
            process.exit(1);
          }
          account = keys.keys[0].accountId || keys.keys[0].account_id;
        }
        
        const result = await client.contacts.listContacts(account);
        const contacts = result.contacts || [];
        
        if (globalOpts.json) {
          console.log(JSON.stringify(contacts, null, 2));
        } else {
          console.log(chalk.cyan('👥 Your Contacts (Web of Trust)\n'));
          
          if (contacts.length === 0) {
            console.log(chalk.gray('No contacts yet. Add someone with:'));
            console.log(chalk.gray('  ion-hm contact-add <account-id> --name "Their Name"'));
          } else {
            for (const contact of contacts) {
              console.log(chalk.bold(contact.name || 'Unnamed'));
              console.log(chalk.gray(`  Account: ${contact.subject}`));
              console.log(chalk.gray(`  Added: ${contact.createTime || contact.create_time || 'unknown'}`));
              console.log();
            }
            console.log(chalk.gray(`Total: ${contacts.length} contacts`));
          }
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Add contact
  program
    .command('contact-add')
    .description('Add someone to your contacts (trust them)')
    .argument('<subject>', 'Account ID of the person to add')
    .option('-n, --name <name>', 'Friendly name for this contact', 'Unknown')
    .option('-k, --key <name>', 'Signing key to use')
    .option('-a, --account <id>', 'Your account ID (derives from key if not specified)')
    .action(async (subject, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        
        // Get key and account
        let keyName = options.key;
        let account = options.account;
        
        if (!keyName) {
          const keys = await client.daemon.listKeys();
          if (!keys.keys || keys.keys.length === 0) {
            console.error(chalk.red('No signing keys found. Create one with: ion-hm keys generate <name>'));
            process.exit(1);
          }
          keyName = keys.keys[0].name;
          account = account || keys.keys[0].accountId || keys.keys[0].account_id;
        }
        
        if (!account) {
          const keys = await client.daemon.listKeys();
          const key = keys.keys.find(k => k.name === keyName);
          if (key) {
            account = key.accountId || key.account_id;
          }
        }
        
        const result = await client.contacts.createContact(account, keyName, subject, options.name);
        
        if (globalOpts.json) {
          console.log(JSON.stringify(result, null, 2));
        } else {
          console.log(chalk.green('✅ Contact added!'));
          console.log();
          console.log(chalk.bold('Name:'), options.name);
          console.log(chalk.bold('Account:'), subject);
          console.log();
          console.log(chalk.gray('They are now in your web of trust.'));
          console.log(chalk.gray('Subscribe to their updates with: ion-hm subscribe ' + subject));
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Remove contact
  program
    .command('contact-remove')
    .description('Remove someone from your contacts')
    .argument('<id>', 'Contact ID to remove')
    .action(async (id, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        await client.contacts.deleteContact(id);
        
        if (!globalOpts.quiet) {
          console.log(chalk.green('✅ Contact removed'));
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // ============== SUBSCRIPTIONS ==============

  // List subscriptions
  program
    .command('subscriptions')
    .description('List your subscriptions')
    .action(async (options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        const result = await client.subscriptions.listSubscriptions();
        const subs = result.subscriptions || [];
        
        if (globalOpts.json) {
          console.log(JSON.stringify(subs, null, 2));
        } else {
          console.log(chalk.cyan('📡 Your Subscriptions\n'));
          
          if (subs.length === 0) {
            console.log(chalk.gray('No subscriptions yet. Subscribe to someone with:'));
            console.log(chalk.gray('  ion-hm subscribe <account-id>'));
          } else {
            for (const sub of subs) {
              const path = sub.path || '/';
              const recursive = sub.recursive ? ' (recursive)' : '';
              console.log(chalk.bold(`hm://${sub.account}${path}`) + chalk.gray(recursive));
            }
            console.log();
            console.log(chalk.gray(`Total: ${subs.length} subscriptions`));
          }
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Subscribe
  program
    .command('subscribe')
    .description('Subscribe to an account (get their updates)')
    .argument('<account>', 'Account ID to subscribe to')
    .argument('[path]', 'Specific path to subscribe to', '')
    .option('--no-recursive', 'Only subscribe to exact path, not children')
    .action(async (account, path, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        await client.subscriptions.subscribe(account, path, options.recursive !== false);
        
        if (globalOpts.json) {
          console.log(JSON.stringify({ success: true, account, path }));
        } else {
          const target = path ? `hm://${account}${path}` : `hm://${account}`;
          console.log(chalk.green('✅ Subscribed to'), chalk.bold(target));
          console.log();
          console.log(chalk.gray('You will now receive updates from this account.'));
          console.log(chalk.gray('Your daemon will sync their content automatically.'));
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Unsubscribe
  program
    .command('unsubscribe')
    .description('Unsubscribe from an account')
    .argument('<account>', 'Account ID to unsubscribe from')
    .argument('[path]', 'Specific path to unsubscribe from', '')
    .action(async (account, path, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        await client.subscriptions.unsubscribe(account, path);
        
        if (!globalOpts.quiet) {
          const target = path ? `hm://${account}${path}` : `hm://${account}`;
          console.log(chalk.green('✅ Unsubscribed from'), chalk.bold(target));
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Trust (alias for contact-add + subscribe)
  program
    .command('trust')
    .description('Add to contacts AND subscribe (full trust)')
    .argument('<account>', 'Account ID to trust')
    .option('-n, --name <name>', 'Friendly name', 'Trusted Contact')
    .option('-k, --key <name>', 'Signing key to use')
    .action(async (subject, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        
        // Get key and account
        let keyName = options.key;
        let account;
        
        const keys = await client.daemon.listKeys();
        if (!keys.keys || keys.keys.length === 0) {
          console.error(chalk.red('No signing keys found. Create one with: ion-hm keys generate <name>'));
          process.exit(1);
        }
        
        if (!keyName) {
          keyName = keys.keys[0].name;
        }
        
        const key = keys.keys.find(k => k.name === keyName);
        if (key) {
          account = key.accountId || key.account_id;
        }
        
        // Add contact
        if (!globalOpts.quiet) {
          console.log(chalk.gray('Adding to contacts...'));
        }
        await client.contacts.createContact(account, keyName, subject, options.name);
        
        // Subscribe
        if (!globalOpts.quiet) {
          console.log(chalk.gray('Subscribing to updates...'));
        }
        await client.subscriptions.subscribe(subject, '', true);
        
        if (globalOpts.json) {
          console.log(JSON.stringify({ success: true, contact: subject, name: options.name }));
        } else {
          console.log();
          console.log(chalk.green('✅ Trusted!'), chalk.bold(options.name));
          console.log(chalk.gray(`   Account: ${subject}`));
          console.log();
          console.log(chalk.gray('They are now in your web of trust and you will receive their updates.'));
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });
}
