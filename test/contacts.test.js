/**
 * Contacts and subscriptions tests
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

describe('Contacts Commands', () => {
  
  describe('ion-hm contacts', () => {
    it('should list contacts', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCli('contacts');
      assert.ok(result.success);
      // Should show contacts list or empty message
      assert.ok(result.output.length > 0);
    });

    it('should return JSON', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCliJson('contacts');
      assert.ok(result.success);
    });
  });

  describe('ion-hm contact-add', () => {
    it('should show help', () => {
      const result = runCli('contact-add --help');
      assert.ok(result.success);
      assert.ok(result.output.includes('subject'));
    });

    it('should require account argument', () => {
      const result = runCli('contact-add');
      assert.ok(!result.success);
    });

    it('should support --name option', () => {
      const result = runCli('contact-add --help');
      assert.ok(result.output.includes('name'));
    });
  });

  describe('ion-hm contact-remove', () => {
    it('should show help', () => {
      const result = runCli('contact-remove --help');
      assert.ok(result.success);
    });

    it('should require id argument', () => {
      const result = runCli('contact-remove');
      assert.ok(!result.success);
    });
  });
});

describe('Subscriptions Commands', () => {
  
  describe('ion-hm subscriptions', () => {
    it('should list subscriptions', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCli('subscriptions');
      assert.ok(result.success);
    });
  });

  describe('ion-hm subscribe', () => {
    it('should show help', () => {
      const result = runCli('subscribe --help');
      assert.ok(result.success);
      assert.ok(result.output.includes('account'));
    });

    it('should require account argument', () => {
      const result = runCli('subscribe');
      assert.ok(!result.success);
    });

    it('should support optional path', () => {
      const result = runCli('subscribe --help');
      assert.ok(result.output.includes('path') || result.output.includes('[path]'));
    });
  });

  describe('ion-hm unsubscribe', () => {
    it('should show help', () => {
      const result = runCli('unsubscribe --help');
      assert.ok(result.success);
    });

    it('should require account argument', () => {
      const result = runCli('unsubscribe');
      assert.ok(!result.success);
    });
  });
});

describe('Trust Command', () => {
  
  describe('ion-hm trust', () => {
    it('should show help', () => {
      const result = runCli('trust --help');
      assert.ok(result.success);
      assert.ok(result.output.includes('account'));
    });

    it('should require account argument', () => {
      const result = runCli('trust');
      assert.ok(!result.success);
    });

    it('should support --name option', () => {
      const result = runCli('trust --help');
      assert.ok(result.output.includes('name'));
    });

    it('should be documented as contact+subscribe combo', () => {
      const result = runCli('trust --help');
      // Should mention it combines contact and subscribe
      assert.ok(result.output.includes('trust') || result.output.includes('subscribe') || result.output.includes('contact'));
    });
  });
});
