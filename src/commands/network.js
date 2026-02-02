/**
 * Network commands - Sync and peer management
 */

import chalk from 'chalk';
import { createClient } from '../grpc-client.js';

export function setupNetworkCommands(program) {
  // Status command
  program
    .command('status')
    .description('Show daemon status')
    .action(async (options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        const info = await client.daemon.getInfo();
        
        if (globalOpts.json) {
          console.log(JSON.stringify(info, null, 2));
        } else {
          console.log(chalk.cyan('🌐 Seed Daemon Status\n'));
          
          const stateColors = {
            ACTIVE: chalk.green,
            STARTING: chalk.yellow,
            MIGRATING: chalk.yellow,
          };
          const stateColor = stateColors[info.state] || chalk.white;
          
          console.log(chalk.bold('State:'), stateColor(info.state));
          console.log(chalk.bold('Peer ID:'), info.peer_id);
          console.log(chalk.bold('Protocol:'), info.protocol_id);
          console.log(chalk.bold('Started:'), info.start_time);
          
          if (info.tasks && info.tasks.length > 0) {
            console.log();
            console.log(chalk.bold('Active Tasks:'));
            for (const task of info.tasks) {
              const progress = task.total > 0 
                ? ` (${task.completed}/${task.total})`
                : '';
              console.log(`  - ${task.task_name}: ${task.description}${progress}`);
            }
          }
        }
      } catch (error) {
        console.error(chalk.red('Error connecting to daemon:'), error.message);
        console.log();
        console.log(chalk.gray('Is the Seed daemon running? Try:'));
        console.log(chalk.gray('  seed-daemon -data-dir ~/.seed-daemon'));
        process.exit(1);
      }
    });

  // Sync command
  program
    .command('sync')
    .description('Force sync with peers')
    .action(async (options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        await client.daemon.forceSync();
        
        console.log(chalk.green('✅ Sync triggered'));
        console.log(chalk.gray('Background sync will continue...'));
        
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Announce (publish to peers)
  program
    .command('announce <url>')
    .description('Announce a document to peers')
    .option('--peer <id>', 'Specific peer to announce to (can be repeated)', collectPeers, [])
    .action(async (url, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        // Parse URL
        const { account, path } = parseHmUrl(url);
        
        // For now, just trigger sync - the daemon handles announcement
        const client = await createClient(globalOpts.daemon);
        await client.daemon.forceSync();
        
        console.log(chalk.green('✅ Document will be announced during sync'));
        console.log(chalk.gray('The daemon syncs documents with connected peers automatically.'));
        
        if (options.peer.length > 0) {
          console.log(chalk.yellow('\n⚠️  Specific peer targeting not yet implemented.'));
          console.log(chalk.gray('Documents are announced to all connected peers.'));
        }
        
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Help for common servers
  program
    .command('servers')
    .description('Show list of common Seed servers')
    .action(() => {
      console.log(chalk.cyan('🌐 Common Seed Servers\n'));
      
      const servers = [
        { name: 'Hyper Media (production)', url: 'https://hyper.media', peer: '12D3KooWEDdEeuY3oHCSKtn1eC7tU9qNWjF9bb8sCtHzpuCjvomQ' },
        { name: 'Staging', url: 'https://staging.hyper.media', peer: '12D3KooWMK6YJNcLuwwLBQigfQUsu5B71mdwf89bKusbVoYHoHPH' },
        { name: 'Seed (landing)', url: 'https://seed.hyper.media', peer: null },
      ];
      
      for (const s of servers) {
        console.log(chalk.bold(s.name));
        console.log(chalk.gray(`  URL: ${s.url}`));
        if (s.peer) {
          console.log(chalk.gray(`  Peer ID: ${s.peer}`));
        }
        console.log();
      }
      
      console.log(chalk.gray('Connect to a server by setting the daemon URL:'));
      console.log(chalk.gray('  molt-shm --daemon <ip>:55002 status'));
    });
}

function parseHmUrl(url) {
  let cleaned = url.replace(/^hm:\/\//, '');
  const parts = cleaned.split('/');
  const account = parts[0];
  const pathParts = parts.slice(1).filter(p => p);
  const path = pathParts.length > 0 ? '/' + pathParts.join('/') : '';
  return { account, path };
}

function collectPeers(val, acc) {
  acc.push(val);
  return acc;
}
