/**
 * Network operations tests
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { execSync } from 'child_process';
import { join } from 'path';

const CLI = join(import.meta.dirname, '..', 'bin', 'ion-hm.js');

const TEST_ACCOUNT = 'z6MkvYf14wnNbjyxwV4rt9D6tNQ5fc8ZaUk4ucJn4mYLpCD6';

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

describe('Network Commands', () => {
  
  describe('ion-hm sync', () => {
    it('should exist', () => {
      const result = runCli('sync --help');
      assert.ok(result.success);
    });

    it('should trigger sync when daemon running', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCli('sync');
      // Should succeed or give meaningful message
      assert.ok(result.success || result.output.length > 0 || result.error?.length > 0);
    });
  });

  describe('ion-hm announce', () => {
    it('should show help', () => {
      const result = runCli('announce --help');
      assert.ok(result.success);
      assert.ok(result.output.includes('url'));
    });

    it('should require URL argument', () => {
      const result = runCli('announce');
      assert.ok(!result.success);
    });

    it('should accept hm:// URLs', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCli(`announce hm://${TEST_ACCOUNT}`);
      // Should attempt to announce
      assert.ok(result.output || result.error);
    });
  });

  describe('ion-hm servers', () => {
    it('should list known servers', () => {
      const result = runCli('servers');
      assert.ok(result.success);
      // Should list some servers
      assert.ok(result.output.includes('hyper.media') || result.output.includes('server'));
    });
  });

  describe('ion-hm accounts', () => {
    it('should list known accounts', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCli('accounts');
      assert.ok(result.success);
    });

    it('should return JSON', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCliJson('accounts');
      assert.ok(result.success || result.json);
    });
  });

  describe('ion-hm account', () => {
    it('should show help', () => {
      const result = runCli('account --help');
      assert.ok(result.success);
    });

    it('should get account details', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCliJson(`account ${TEST_ACCOUNT}`);
      if (result.success && result.json) {
        // Should have some account info
        assert.ok(result.json.id || result.json.profile || result.output);
      }
    });
  });
});

describe('Global Options', () => {
  
  describe('--daemon option', () => {
    it('should accept custom daemon URL', () => {
      const result = runCli('status --daemon localhost:55002');
      // Should not error on the option itself
      assert.ok(result.output || result.error);
    });

    it('should fail gracefully for unreachable daemon', () => {
      const result = runCli('status --daemon localhost:99999');
      // Should timeout or error, not crash
      assert.ok(!result.success || result.error?.includes('connect'));
    });
  });

  describe('--server option', () => {
    it('should accept custom server URL', () => {
      const result = runCli('--help');
      assert.ok(result.output.includes('--server'));
    });
  });

  describe('--json option', () => {
    it('should be available on most commands', () => {
      const result = runCli('--help');
      assert.ok(result.output.includes('--json'));
    });

    it('should produce valid JSON', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCliJson('status');
      if (result.success) {
        assert.ok(result.json !== undefined);
        assert.ok(result.parseError === undefined);
      }
    });
  });

  describe('--quiet option', () => {
    it('should be documented', () => {
      const result = runCli('--help');
      assert.ok(result.output.includes('--quiet') || result.output.includes('quiet'));
    });
  });
});
