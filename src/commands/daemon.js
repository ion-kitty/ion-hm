/**
 * Daemon management commands - start, stop, status, restart
 */

import chalk from 'chalk';
import { spawn, exec, execSync } from 'child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import { createClient } from '../grpc-client.js';

// Default paths
const DEFAULT_DAEMON_PATH = join(homedir(), 'seed-hypermedia-src', 'seed-daemon');
const DEFAULT_DATA_DIR = join(homedir(), '.seed-daemon');
const PID_FILE = join(DEFAULT_DATA_DIR, 'daemon.pid');

/**
 * Get daemon configuration
 */
function getDaemonConfig() {
  const configPath = join(homedir(), '.config', 'ion-hm', 'config.json');
  const defaults = {
    daemonPath: DEFAULT_DAEMON_PATH,
    dataDir: DEFAULT_DATA_DIR,
    grpcPort: 55002,
    httpPort: 55001,
    env: {
      SEED_FILE_KEYSTORE: '1'
    }
  };
  
  if (existsSync(configPath)) {
    try {
      const config = JSON.parse(readFileSync(configPath, 'utf-8'));
      return { ...defaults, ...config };
    } catch (e) {
      return defaults;
    }
  }
  return defaults;
}

/**
 * Check if daemon is running
 */
async function isDaemonRunning(grpcUrl = 'localhost:55002') {
  try {
    const client = await createClient(grpcUrl);
    const info = await client.daemon.getInfo();
    return { running: true, info };
  } catch (e) {
    return { running: false, info: null };
  }
}

/**
 * Find daemon process by checking for seed-daemon in process list
 */
function findDaemonPid() {
  try {
    const result = execSync('pgrep -f "seed-daemon.*-data-dir"', { encoding: 'utf-8' });
    const pids = result.trim().split('\n').filter(p => p);
    return pids.length > 0 ? parseInt(pids[0]) : null;
  } catch (e) {
    return null;
  }
}

/**
 * Start the daemon
 */
async function startDaemon(options = {}) {
  const config = getDaemonConfig();
  const daemonPath = options.daemonPath || config.daemonPath;
  const dataDir = options.dataDir || config.dataDir;
  
  // Check if already running
  const status = await isDaemonRunning();
  if (status.running) {
    return { success: false, error: 'Daemon is already running', info: status.info };
  }
  
  // Check if daemon binary exists
  if (!existsSync(daemonPath)) {
    return { success: false, error: `Daemon binary not found at: ${daemonPath}` };
  }
  
  // Ensure data directory exists
  if (!existsSync(dataDir)) {
    mkdirSync(dataDir, { recursive: true });
  }
  
  // Build environment
  const env = {
    ...process.env,
    ...config.env,
    ...(options.env || {})
  };
  
  // Start daemon
  const args = ['-data-dir', dataDir];
  if (options.grpcPort) args.push('-grpc-port', String(options.grpcPort));
  if (options.httpPort) args.push('-http-port', String(options.httpPort));
  
  const daemon = spawn(daemonPath, args, {
    env,
    detached: true,
    stdio: ['ignore', 'ignore', 'ignore']
  });
  
  daemon.unref();
  
  // Save PID
  writeFileSync(PID_FILE, String(daemon.pid));
  
  // Wait a moment and verify it started
  await new Promise(resolve => setTimeout(resolve, 2000));
  
  const newStatus = await isDaemonRunning();
  if (newStatus.running) {
    return { success: true, pid: daemon.pid, info: newStatus.info };
  } else {
    return { success: false, error: 'Daemon started but failed to respond', pid: daemon.pid };
  }
}

/**
 * Stop the daemon
 */
async function stopDaemon(options = {}) {
  const pid = findDaemonPid();
  
  if (!pid) {
    const status = await isDaemonRunning();
    if (!status.running) {
      return { success: false, error: 'Daemon is not running' };
    }
  }
  
  try {
    // Try graceful shutdown first
    if (pid) {
      process.kill(pid, 'SIGTERM');
    }
    
    // Wait for shutdown
    let attempts = 0;
    while (attempts < 10) {
      await new Promise(resolve => setTimeout(resolve, 500));
      const status = await isDaemonRunning();
      if (!status.running) {
        // Clean up PID file
        if (existsSync(PID_FILE)) {
          try { execSync(`rm ${PID_FILE}`); } catch (e) {}
        }
        return { success: true };
      }
      attempts++;
    }
    
    // Force kill if still running
    if (pid) {
      process.kill(pid, 'SIGKILL');
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    
    return { success: true, forced: true };
  } catch (e) {
    return { success: false, error: e.message };
  }
}

/**
 * Get detailed daemon status
 */
async function getDaemonStatus(grpcUrl = 'localhost:55002') {
  const status = await isDaemonRunning(grpcUrl);
  const pid = findDaemonPid();
  const config = getDaemonConfig();
  
  return {
    running: status.running,
    pid,
    info: status.info,
    config: {
      daemonPath: config.daemonPath,
      dataDir: config.dataDir
    }
  };
}

export function setupDaemonCommands(program) {
  // Status command
  program
    .command('status')
    .description('Show daemon status')
    .action(async (options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        const status = await getDaemonStatus(globalOpts.daemon);
        
        if (globalOpts.json) {
          console.log(JSON.stringify(status, null, 2));
        } else {
          if (status.running) {
            console.log(chalk.green('✓ Daemon is running\n'));
            console.log(`  State: ${chalk.cyan(status.info?.state || 'ACTIVE')}`);
            console.log(`  Peer ID: ${chalk.gray(status.info?.peerId || 'unknown')}`);
            console.log(`  Protocol: ${chalk.gray(status.info?.protocolId || 'unknown')}`);
            if (status.pid) console.log(`  PID: ${chalk.gray(status.pid)}`);
            if (status.info?.startTime) {
              const uptime = Date.now() - new Date(status.info.startTime).getTime();
              const hours = Math.floor(uptime / 3600000);
              const mins = Math.floor((uptime % 3600000) / 60000);
              console.log(`  Uptime: ${chalk.gray(`${hours}h ${mins}m`)}`);
            }
          } else {
            console.log(chalk.red('✗ Daemon is not running'));
            console.log(chalk.gray(`\n  Start with: ion-hm start`));
          }
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Start command
  program
    .command('start')
    .description('Start the seed daemon')
    .option('--daemon-path <path>', 'Path to seed-daemon binary')
    .option('--data-dir <path>', 'Data directory')
    .option('--grpc-port <port>', 'gRPC port', '55002')
    .option('--http-port <port>', 'HTTP port', '55001')
    .action(async (options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        console.log(chalk.gray('Starting daemon...'));
        const result = await startDaemon(options);
        
        if (globalOpts.json) {
          console.log(JSON.stringify(result, null, 2));
        } else {
          if (result.success) {
            console.log(chalk.green('✓ Daemon started successfully'));
            console.log(`  PID: ${chalk.gray(result.pid)}`);
            console.log(`  Peer ID: ${chalk.gray(result.info?.peerId || 'unknown')}`);
          } else {
            console.error(chalk.red('✗ Failed to start daemon:'), result.error);
            process.exit(1);
          }
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Stop command
  program
    .command('stop')
    .description('Stop the seed daemon')
    .option('-f, --force', 'Force kill')
    .action(async (options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        console.log(chalk.gray('Stopping daemon...'));
        const result = await stopDaemon(options);
        
        if (globalOpts.json) {
          console.log(JSON.stringify(result, null, 2));
        } else {
          if (result.success) {
            console.log(chalk.green('✓ Daemon stopped'));
            if (result.forced) {
              console.log(chalk.yellow('  (forced kill)'));
            }
          } else {
            console.error(chalk.red('✗ Failed to stop daemon:'), result.error);
            process.exit(1);
          }
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Restart command
  program
    .command('restart')
    .description('Restart the seed daemon')
    .option('--daemon-path <path>', 'Path to seed-daemon binary')
    .option('--data-dir <path>', 'Data directory')
    .action(async (options, cmd) => {
      const globalOpts = cmd.optsWithGlobals();
      
      try {
        console.log(chalk.gray('Restarting daemon...'));
        
        // Stop first
        const stopResult = await stopDaemon();
        if (!stopResult.success && stopResult.error !== 'Daemon is not running') {
          console.error(chalk.red('✗ Failed to stop daemon:'), stopResult.error);
          process.exit(1);
        }
        
        // Wait a moment
        await new Promise(resolve => setTimeout(resolve, 1000));
        
        // Start
        const startResult = await startDaemon(options);
        
        if (globalOpts.json) {
          console.log(JSON.stringify({ stop: stopResult, start: startResult }, null, 2));
        } else {
          if (startResult.success) {
            console.log(chalk.green('✓ Daemon restarted successfully'));
            console.log(`  PID: ${chalk.gray(startResult.pid)}`);
          } else {
            console.error(chalk.red('✗ Failed to start daemon:'), startResult.error);
            process.exit(1);
          }
        }
      } catch (error) {
        console.error(chalk.red('Error:'), error.message);
        process.exit(1);
      }
    });

  // Logs command
  program
    .command('logs')
    .description('Show daemon logs (if available)')
    .option('-f, --follow', 'Follow log output')
    .option('-n, --lines <n>', 'Number of lines to show', '50')
    .action(async (options, cmd) => {
      const config = getDaemonConfig();
      const logPath = join(config.dataDir, 'daemon.log');
      
      if (!existsSync(logPath)) {
        console.log(chalk.yellow('No log file found at:'), logPath);
        console.log(chalk.gray('Daemon may be logging to stdout or a different location.'));
        return;
      }
      
      try {
        if (options.follow) {
          const tail = spawn('tail', ['-f', '-n', options.lines, logPath], { stdio: 'inherit' });
          tail.on('error', (err) => {
            console.error(chalk.red('Error:'), err.message);
          });
        } else {
          execSync(`tail -n ${options.lines} ${logPath}`, { stdio: 'inherit' });
        }
      } catch (error) {
        console.error(chalk.red('Error reading logs:'), error.message);
      }
    });
}

// Export for testing
export { isDaemonRunning, startDaemon, stopDaemon, getDaemonStatus, getDaemonConfig };
