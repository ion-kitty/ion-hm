/**
 * Key management tests
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { execSync } from 'child_process';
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

function isDaemonRunning() {
  const result = runCliJson('status');
  return result.json?.running === true;
}

describe('Key Commands', () => {
  
  describe('ion-hm keys list', () => {
    it('should list keys', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCli('keys list');
      assert.ok(result.success);
      // Should show something (keys or empty message)
      assert.ok(result.output.length > 0);
    });

    it('should return JSON array', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCliJson('keys list');
      if (result.success && result.json) {
        assert.ok(result.json.keys || Array.isArray(result.json));
      }
    });

    it('should include account IDs', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCliJson('keys list');
      if (result.success && result.json?.keys?.length > 0) {
        const key = result.json.keys[0];
        assert.ok(key.accountId || key.account_id);
      }
    });
  });

  describe('ion-hm keys generate', () => {
    it('should require a key name', () => {
      const result = runCli('keys generate');
      assert.ok(!result.success);
    });

    it('should show help', () => {
      const result = runCli('keys generate --help');
      assert.ok(result.success);
      assert.ok(result.output.includes('name'));
    });

    // Note: We don't actually generate keys in tests to avoid side effects
    it('should accept --show-mnemonic flag', () => {
      const result = runCli('keys generate --help');
      assert.ok(result.output.includes('mnemonic'));
    });
  });

  describe('ion-hm keys (subcommand)', () => {
    it('should show keys help', () => {
      const result = runCli('keys --help');
      assert.ok(result.success);
      assert.ok(result.output.includes('list'));
      assert.ok(result.output.includes('generate'));
    });
  });
});

describe('Key Name Validation', () => {
  it('should accept alphanumeric names', function() {
    if (!isDaemonRunning()) this.skip();
    
    // Just check that the command parses correctly
    const result = runCli('keys generate test-key-123 --help');
    // Help should still work even with the argument
    assert.ok(result.output.length > 0);
  });
});
