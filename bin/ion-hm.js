#!/usr/bin/env node
import { program } from 'commander';
import chalk from 'chalk';
import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

// Import commands
import { setupReadCommands } from '../src/commands/read.js';
import { setupWriteCommands } from '../src/commands/write.js';
import { setupKeyCommands } from '../src/commands/keys.js';
import { setupNetworkCommands } from '../src/commands/network.js';
import { setupContactsCommands } from '../src/commands/contacts.js';
import { registerRefsCommands } from '../src/commands/refs.js';
import { setupDaemonCommands } from '../src/commands/daemon.js';
import { setupValidateCommands } from '../src/commands/validate-cmd.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf-8'));

program
  .name('ion-hm')
  .description('⚡ Seed Hypermedia CLI - documents, keys, and daemon management')
  .version(pkg.version)
  .option('-d, --daemon <url>', 'Daemon gRPC URL', 'localhost:55002')
  .option('-s, --server <url>', 'Server URL for read operations', 'https://hyper.media')
  .option('--json', 'Output as JSON')
  .option('--quiet', 'Minimal output');

// Setup command groups
setupDaemonCommands(program);
setupReadCommands(program);
setupWriteCommands(program);
setupKeyCommands(program);
setupNetworkCommands(program);
setupContactsCommands(program);
registerRefsCommands(program);
setupValidateCommands(program);

// Custom help
program.addHelpText('after', `

${chalk.cyan('Daemon Management:')}
  ${chalk.gray('# Check daemon status')}
  ion-hm status
  
  ${chalk.gray('# Start the daemon')}
  ion-hm start
  
  ${chalk.gray('# Stop the daemon')}
  ion-hm stop
  
  ${chalk.gray('# Restart the daemon')}
  ion-hm restart

${chalk.cyan('Documents:')}
  ${chalk.gray('# Read a document')}
  ion-hm get hm://z6Mk.../my-doc --md
  
  ${chalk.gray('# Create a new document')}
  ion-hm create my-key "My Title" "Hello world content"
  
  ${chalk.gray('# Create from markdown file')}  
  ion-hm create-from-md my-key /path/to/document.md
  
  ${chalk.gray('# Update existing document')}
  ion-hm update my-key hm://z6Mk.../path --add-block "New paragraph"

${chalk.cyan('Keys:')}
  ${chalk.gray('# List signing keys')}
  ion-hm keys list
  
  ${chalk.gray('# Generate new key')}
  ion-hm keys generate my-new-key

${chalk.cyan('Web of Trust:')}
  ${chalk.gray('# List your contacts')}
  ion-hm contacts
  
  ${chalk.gray('# Add someone to your web of trust')}
  ion-hm trust z6Mk... --name "FriendBot"
  
  ${chalk.gray('# Subscribe to updates')}
  ion-hm subscribe z6Mk...

${chalk.cyan('Branching & Refs (like git!):')}
  ${chalk.gray('# Branch (fork) someone\'s document')}
  ion-hm branch my-key hm://z6Mk.../doc /my-fork
  
  ${chalk.gray('# Create a redirect')}
  ion-hm redirect my-key /old-path hm://z6Mk.../new-doc

${chalk.cyan('More info:')}
  Run "ion-hm <command> --help" for detailed usage.
`);

program.parse();
