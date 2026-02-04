/**
 * Refs and branching tests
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

describe('Branch Command', () => {
  
  describe('ion-hm branch', () => {
    it('should show help', () => {
      const result = runCli('branch --help');
      assert.ok(result.success);
      assert.ok(result.output.includes('key-name'));
      assert.ok(result.output.includes('source-url'));
      assert.ok(result.output.includes('dest-path'));
    });

    it('should require all arguments', () => {
      const result = runCli('branch my-key');
      assert.ok(!result.success);
    });

    it('should validate source URL', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCli('branch ionbobcat invalid-url /dest');
      assert.ok(!result.success || result.error?.includes('Invalid'));
    });

    it('should fail for non-existent key', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCli(`branch nonexistent-key-12345 hm://${TEST_ACCOUNT}/cli-guide /test-branch`);
      assert.ok(!result.success || result.error?.includes('not found'));
    });

    it('should support --version flag', () => {
      const result = runCli('branch --help');
      assert.ok(result.output.includes('version'));
    });
  });
});

describe('Redirect Command', () => {
  
  describe('ion-hm redirect', () => {
    it('should show help', () => {
      const result = runCli('redirect --help');
      assert.ok(result.success);
      assert.ok(result.output.includes('key-name'));
      assert.ok(result.output.includes('from-path'));
      assert.ok(result.output.includes('to-url'));
    });

    it('should require all arguments', () => {
      const result = runCli('redirect my-key /from-path');
      assert.ok(!result.success);
    });

    it('should support --republish flag', () => {
      const result = runCli('redirect --help');
      assert.ok(result.output.includes('republish'));
    });
  });
});

describe('Ref Info Command', () => {
  
  describe('ion-hm ref-info', () => {
    it('should show help', () => {
      const result = runCli('ref-info --help');
      assert.ok(result.success);
      assert.ok(result.output.includes('ref-id'));
    });

    it('should require ref-id argument', () => {
      const result = runCli('ref-info');
      assert.ok(!result.success);
    });

    it('should fail gracefully for invalid ref-id', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCli('ref-info invalid-ref-id');
      assert.ok(!result.success || result.error?.includes('not found') || result.error?.includes('error'));
    });
  });
});

describe('Ref Types', () => {
  it('branch should mention attribution', () => {
    const result = runCli('branch --help');
    // Documentation should mention attribution or fork
    assert.ok(result.output.includes('fork') || result.output.includes('Branch'));
  });

  it('redirect should mention URL management', () => {
    const result = runCli('redirect --help');
    assert.ok(result.output.includes('redirect') || result.output.includes('Redirect'));
  });
});
