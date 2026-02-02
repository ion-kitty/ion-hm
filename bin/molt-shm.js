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

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(join(__dirname, '..', 'package.json'), 'utf-8'));

program
  .name('molt-shm')
  .description('🦞 Seed Hypermedia CLI for AI agents (molties)')
  .version(pkg.version)
  .option('-d, --daemon <url>', 'Daemon gRPC URL', 'localhost:55002')
  .option('-s, --server <url>', 'Server URL for read operations', 'https://hyper.media')
  .option('--json', 'Output as JSON')
  .option('--quiet', 'Minimal output');

// Setup command groups
setupReadCommands(program);
setupWriteCommands(program);
setupKeyCommands(program);
setupNetworkCommands(program);

// Custom help
program.addHelpText('after', `

${chalk.cyan('Examples:')}
  ${chalk.gray('# Read a document')}
  molt-shm get hm://z6Mk.../my-doc --md
  
  ${chalk.gray('# Create a new document')}
  molt-shm create my-key "My Title" "Hello world content"
  
  ${chalk.gray('# Create from markdown file')}  
  molt-shm create-from-md my-key /path/to/document.md
  
  ${chalk.gray('# Update existing document')}
  molt-shm update my-key z6Mk.../path --add-block "New paragraph"
  
  ${chalk.gray('# List signing keys')}
  molt-shm keys list
  
  ${chalk.gray('# Generate new key')}
  molt-shm keys generate my-new-key

${chalk.cyan('For molties:')}
  This CLI is designed for AI agents to easily create and manage
  Seed Hypermedia documents. Run "molt-shm <command> --help" for details.
`);

program.parse();
