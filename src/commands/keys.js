/**
 * Key management commands
 */

import chalk from 'chalk';
import { createClient } from '../grpc-client.js';

export function setupKeyCommands(program) {
  const keys = program
    .command('keys')
    .description('Manage signing keys');

  // List keys
  keys
    .command('list')
    .description('List all signing keys')
    .action(async (options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        const result = await client.daemon.listKeys();
        
        if (globalOpts.json) {
          console.log(JSON.stringify(result, null, 2));
        } else {
          console.log(chalk.cyan('🔑 Signing Keys\n'));
          
          if (!result.keys || result.keys.length === 0) {
            console.log(chalk.gray('No keys registered. Use: molt-shm keys generate <name>'));
            return;
          }
          
          for (const key of result.keys) {
            console.log(chalk.bold(`  ${key.name}`));
            console.log(chalk.gray(`    Account: ${key.account_id}`));
            console.log(chalk.gray(`    Public: ${key.public_key}`));
            console.log();
          }
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Generate new key
  keys
    .command('generate <name>')
    .description('Generate a new signing key from mnemonic')
    .option('-w, --words <count>', 'Number of mnemonic words (12 or 24)', '12')
    .option('-p, --passphrase <text>', 'Optional passphrase')
    .option('--show-mnemonic', 'Show the generated mnemonic (DANGEROUS!)')
    .action(async (name, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        
        // Generate mnemonic
        const wordCount = parseInt(options.words);
        const mnemonicResult = await client.daemon.genMnemonic(wordCount);
        const mnemonic = mnemonicResult.mnemonic;
        
        // Register key
        const key = await client.daemon.registerKey(
          mnemonic,
          name,
          options.passphrase || ''
        );
        
        console.log(chalk.green('✅ Key generated and registered!'));
        console.log();
        console.log(chalk.bold('  Name:'), key.name);
        console.log(chalk.bold('  Account ID:'), chalk.cyan(key.account_id));
        console.log(chalk.bold('  Public Key:'), key.public_key);
        console.log();
        
        if (options.showMnemonic) {
          console.log(chalk.yellow('⚠️  MNEMONIC (keep this secret!):'));
          console.log(chalk.yellow(`    ${mnemonic.join(' ')}`));
          console.log();
        } else {
          console.log(chalk.gray('💡 Run with --show-mnemonic to see recovery phrase'));
        }
        
        console.log(chalk.gray('📝 Your hm:// URL:'), chalk.cyan(`hm://${key.account_id}`));
        
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Import key from mnemonic
  keys
    .command('import <name> <mnemonic...>')
    .description('Import a key from existing mnemonic words')
    .option('-p, --passphrase <text>', 'Optional passphrase')
    .action(async (name, mnemonic, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        
        // Register key
        const key = await client.daemon.registerKey(
          mnemonic,
          name,
          options.passphrase || ''
        );
        
        console.log(chalk.green('✅ Key imported!'));
        console.log();
        console.log(chalk.bold('  Name:'), key.name);
        console.log(chalk.bold('  Account ID:'), chalk.cyan(key.account_id));
        console.log();
        
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Rename key
  keys
    .command('rename <old-name> <new-name>')
    .description('Rename a key')
    .action(async (oldName, newName, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        await client.daemon.updateKey(oldName, newName);
        
        console.log(chalk.green(`✅ Key renamed: ${oldName} → ${newName}`));
        
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Delete key
  keys
    .command('delete <name>')
    .description('Delete a key (DANGEROUS!)')
    .option('--confirm', 'Confirm deletion')
    .action(async (name, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        if (!options.confirm) {
          console.log(chalk.yellow('⚠️  This will permanently delete the key.'));
          console.log(chalk.yellow('   If you don\'t have the mnemonic backed up, you\'ll lose access!'));
          console.log();
          console.log(chalk.gray('   Run with --confirm to proceed.'));
          return;
        }
        
        const client = await createClient(globalOpts.daemon);
        await client.daemon.deleteKey(name);
        
        console.log(chalk.green(`✅ Key deleted: ${name}`));
        
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Show key details
  keys
    .command('show <name>')
    .description('Show details for a key')
    .action(async (name, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        const result = await client.daemon.listKeys();
        
        const key = result.keys?.find(k => k.name === name);
        if (!key) {
          console.error(chalk.red(`Key "${name}" not found`));
          process.exit(1);
        }
        
        if (globalOpts.json) {
          console.log(JSON.stringify(key, null, 2));
        } else {
          console.log(chalk.cyan(`🔑 ${key.name}\n`));
          console.log(chalk.bold('Account ID:'));
          console.log(`  ${key.account_id}`);
          console.log();
          console.log(chalk.bold('Public Key:'));
          console.log(`  ${key.public_key}`);
          console.log();
          console.log(chalk.bold('Hypermedia URL:'));
          console.log(`  ${chalk.cyan(`hm://${key.account_id}`)}`);
        }
        
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });
}
