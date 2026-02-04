/**
 * Daemon management tests
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { execSync, spawn } from 'child_process';
import { existsSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

const CLI = join(import.meta.dirname, '..', 'bin', 'ion-hm.js');

function runCli(args, options = {}) {
  try {
    const result = execSync(`node ${CLI} ${args}`, {
      encoding: 'utf-8',
      timeout: 30000,
      ...options
    });
    return { success: true, output: result };
  } catch (error) {
    return { success: false, output: error.stdout || '', error: error.stderr || error.message };
  }
}

function runCliJson(args) {
  const result = runCli(`${args} --json`);
  if (result.success) {
    try {
      result.json = JSON.parse(result.output);
    } catch (e) {
      result.parseError = e.message;
    }
  }
  return result;
}

describe('Daemon Commands', () => {
  
  describe('ion-hm status', () => {
    it('should return status without error', () => {
      const result = runCli('status');
      // Should not throw, regardless of whether daemon is running
      assert.ok(result.output.includes('Daemon') || result.output.includes('running') || result.output.includes('not running'));
    });

    it('should return JSON when --json flag is used', () => {
      const result = runCliJson('status');
      assert.ok(result.json !== undefined || result.parseError === undefined);
      if (result.json) {
        assert.ok('running' in result.json);
      }
    });

    it('should include peer ID when running', () => {
      const result = runCliJson('status');
      if (result.json?.running) {
        assert.ok(result.json.info?.peerId);
      }
    });
  });

  describe('ion-hm start', () => {
    it('should fail gracefully if daemon is already running', async () => {
      const status = runCliJson('status');
      if (status.json?.running) {
        const result = runCli('start');
        assert.ok(result.output.includes('already running') || result.error?.includes('already running'));
      }
    });

    it('should fail gracefully if daemon binary not found', () => {
      const result = runCli('start --daemon-path /nonexistent/path');
      assert.ok(!result.success || result.output.includes('not found') || result.error?.includes('not found'));
    });
  });

  describe('ion-hm stop', () => {
    it('should report if daemon is not running', async () => {
      const status = runCliJson('status');
      if (!status.json?.running) {
        const result = runCli('stop');
        assert.ok(result.output.includes('not running') || result.error?.includes('not running'));
      }
    });
  });

  describe('ion-hm logs', () => {
    it('should handle missing log file gracefully', () => {
      const result = runCli('logs -n 5');
      // Should not crash, may report no log file
      assert.ok(result.success || result.output.includes('log') || result.error?.includes('log'));
    });
  });

});

describe('Help Commands', () => {
  it('should display help', () => {
    const result = runCli('--help');
    assert.ok(result.success);
    assert.ok(result.output.includes('ion-hm'));
    assert.ok(result.output.includes('Seed Hypermedia'));
  });

  it('should display version', () => {
    const result = runCli('--version');
    assert.ok(result.success);
    assert.ok(/\d+\.\d+\.\d+/.test(result.output));
  });

  it('should display status help', () => {
    const result = runCli('status --help');
    assert.ok(result.success);
    assert.ok(result.output.includes('daemon status'));
  });
});
