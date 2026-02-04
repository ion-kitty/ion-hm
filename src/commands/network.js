/**
 * Network commands - Sync and peer management
 */

import chalk from 'chalk';
import { createClient } from '../grpc-client.js';

export function setupNetworkCommands(program) {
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
        { name: 'Dev/Staging', url: 'https://dev.hyper.media', peer: '12D3KooWMjs8x6ST53ZuXAegedQ4dJ2HYYQmFpw1puGpBZmLRCGB' },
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
      
      console.log(chalk.gray('Push to a server with:'));
      console.log(chalk.gray('  ion-hm push hm://account/path --peer <peer-id>'));
    });

  // Push to gateway
  program
    .command('push <url>')
    .description('Push a document to a gateway/peer')
    .option('--peer <id>', 'Peer ID to push to')
    .option('--gateway <url>', 'Gateway URL (will lookup peer ID)')
    .option('-r, --recursive', 'Push recursively')
    .action(async (url, options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const client = await createClient(globalOpts.daemon);
        
        let peerId = options.peer;
        
        // Known gateways
        const knownPeers = {
          'hyper.media': '12D3KooWEDdEeuY3oHCSKtn1eC7tU9qNWjF9bb8sCtHzpuCjvomQ',
          'dev.hyper.media': '12D3KooWMjs8x6ST53ZuXAegedQ4dJ2HYYQmFpw1puGpBZmLRCGB',
        };
        
        if (options.gateway) {
          const host = options.gateway.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
          peerId = knownPeers[host];
          if (!peerId) {
            console.log(chalk.yellow(`Unknown gateway: ${host}`));
            console.log(chalk.gray('Fetching peer ID from gateway...'));
            // Could fetch from gateway /hm/api/config but for now error
            throw new Error(`Unknown gateway. Use --peer to specify peer ID directly.`);
          }
        }
        
        if (!peerId) {
          // Default to production
          peerId = knownPeers['hyper.media'];
          console.log(chalk.gray(`Using default gateway: hyper.media`));
        }
        
        console.log(chalk.gray(`Pushing to peer: ${peerId.slice(0, 20)}...`));
        
        // Use gRPC to push
        const result = await client.resources.pushToPeer({
          addrs: [`/p2p/${peerId}`],
          resources: [url],
          recursive: options.recursive || false
        });
        
        console.log(chalk.green('✅ Push complete'));
        if (result.blobsProcessed) {
          console.log(chalk.gray(`  Blobs sent: ${result.blobsProcessed}`));
        }
        
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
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
