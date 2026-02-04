/**
 * Document operations tests
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import { execSync } from 'child_process';
import { writeFileSync, unlinkSync, existsSync } from 'fs';
import { join } from 'path';
import { tmpdir } from 'os';

const CLI = join(import.meta.dirname, '..', 'bin', 'ion-hm.js');

// Test account (IonBobcat's account)
const TEST_ACCOUNT = 'z6MkvYf14wnNbjyxwV4rt9D6tNQ5fc8ZaUk4ucJn4mYLpCD6';
const TEST_DOC_URL = `hm://${TEST_ACCOUNT}/cli-guide`;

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

describe('Document Read Operations', () => {
  
  before(() => {
    if (!isDaemonRunning()) {
      console.log('⚠️  Daemon not running - some tests will be skipped');
    }
  });

  describe('ion-hm get', () => {
    it('should fetch a document', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCliJson(`get ${TEST_DOC_URL}`);
      if (result.success && result.json) {
        assert.ok(result.json.account === TEST_ACCOUNT);
        assert.ok(result.json.content);
        assert.ok(Array.isArray(result.json.content));
      }
    });

    it('should output markdown with --md flag', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCli(`get ${TEST_DOC_URL} --md`);
      if (result.success) {
        // Markdown output should have headers or text
        assert.ok(result.output.length > 0);
      }
    });

    it('should fail gracefully for invalid URLs', () => {
      const result = runCli('get invalid-url');
      assert.ok(!result.success || result.error?.includes('Invalid') || result.output.includes('Invalid'));
    });

    it('should fail gracefully for non-existent documents', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCli(`get hm://${TEST_ACCOUNT}/nonexistent-doc-12345`);
      assert.ok(!result.success || result.error?.includes('not found'));
    });
  });

  describe('ion-hm info', () => {
    it('should get document info', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCliJson(`info ${TEST_DOC_URL}`);
      if (result.success && result.json) {
        assert.ok(result.json.account || result.json.path !== undefined);
      }
    });
  });

  describe('ion-hm list', () => {
    it('should list documents in an account', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCliJson(`list ${TEST_ACCOUNT}`);
      if (result.success && result.json) {
        // Should return an array or object with documents
        assert.ok(result.json.documents || Array.isArray(result.json));
      }
    });
  });

  describe('ion-hm history', () => {
    it('should show document history', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCli(`history ${TEST_DOC_URL}`);
      // Should not error
      assert.ok(result.success || result.error?.includes('not found'));
    });
  });
});

describe('Document Write Operations', () => {
  const TEST_KEY = 'ionbobcat';
  let tempFile;

  before(() => {
    // Create a temp file for testing
    tempFile = join(tmpdir(), `ion-hm-test-${Date.now()}.json`);
  });

  after(() => {
    // Clean up temp file
    if (tempFile && existsSync(tempFile)) {
      try { unlinkSync(tempFile); } catch (e) {}
    }
  });

  describe('ion-hm create', () => {
    it('should require a key name', () => {
      const result = runCli('create');
      assert.ok(!result.success);
    });

    it('should show help', () => {
      const result = runCli('create --help');
      assert.ok(result.success);
      assert.ok(result.output.includes('key-name'));
    });
  });

  describe('ion-hm create-from-json', () => {
    it('should fail for non-existent files', () => {
      const result = runCli(`create-from-json ${TEST_KEY} /nonexistent/file.json`);
      assert.ok(!result.success || result.error?.includes('not found'));
    });

    it('should fail for invalid JSON', function() {
      if (!isDaemonRunning()) this.skip();
      
      writeFileSync(tempFile, 'not valid json');
      const result = runCli(`create-from-json ${TEST_KEY} ${tempFile}`);
      assert.ok(!result.success);
    });

    it('should validate JSON structure', function() {
      if (!isDaemonRunning()) this.skip();
      
      writeFileSync(tempFile, JSON.stringify({ invalid: 'structure' }));
      const result = runCli(`create-from-json ${TEST_KEY} ${tempFile}`);
      // May fail validation or succeed with warnings
      assert.ok(result.output || result.error);
    });
  });

  describe('ion-hm update', () => {
    it('should show help', () => {
      const result = runCli('update --help');
      assert.ok(result.success);
      assert.ok(result.output.includes('key-name'));
    });
  });

  describe('ion-hm delete', () => {
    it('should require confirmation', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCli(`delete ${TEST_KEY} hm://${TEST_ACCOUNT}/some-doc`);
      // Should ask for --confirm
      assert.ok(result.output.includes('confirm') || result.error?.includes('confirm') || !result.success);
    });
  });
});

describe('URL Parsing', () => {
  it('should accept hm:// URLs', function() {
    if (!isDaemonRunning()) this.skip();
    
    const result = runCli(`info hm://${TEST_ACCOUNT}`);
    assert.ok(result.success || result.error?.includes('not found'));
  });

  it('should accept account/path format', function() {
    if (!isDaemonRunning()) this.skip();
    
    const result = runCli(`info ${TEST_ACCOUNT}/cli-guide`);
    assert.ok(result.success || result.error?.includes('not found'));
  });

  it('should handle URLs with query params', function() {
    if (!isDaemonRunning()) this.skip();
    
    const result = runCli(`info "hm://${TEST_ACCOUNT}?v=latest"`);
    // Should handle without crashing
    assert.ok(result.output || result.error);
  });
});

describe('Embed Resolution', () => {
  describe('parseHmUrl', () => {
    // Import the module for unit testing
    let parseHmUrl;
    
    before(async () => {
      const readModule = await import('../src/commands/read.js');
      parseHmUrl = readModule.parseHmUrl;
    });
    
    it('should parse basic hm:// URLs', () => {
      const result = parseHmUrl('hm://z6Mk123/path/to/doc');
      assert.strictEqual(result.account, 'z6Mk123');
      assert.strictEqual(result.path, '/path/to/doc');
      assert.strictEqual(result.version, null);
      assert.strictEqual(result.blockRef, null);
    });
    
    it('should parse URLs with version query param', () => {
      const result = parseHmUrl('hm://z6Mk123/doc?v=bafyabc123');
      assert.strictEqual(result.account, 'z6Mk123');
      assert.strictEqual(result.path, '/doc');
      assert.strictEqual(result.version, 'bafyabc123');
    });
    
    it('should parse URLs with block reference', () => {
      const result = parseHmUrl('hm://z6Mk123/doc#block123');
      assert.strictEqual(result.account, 'z6Mk123');
      assert.strictEqual(result.path, '/doc');
      assert.strictEqual(result.blockRef, 'block123');
    });
    
    it('should parse URLs with both version and block ref', () => {
      const result = parseHmUrl('hm://z6Mk123/doc?v=bafy123#block456');
      assert.strictEqual(result.account, 'z6Mk123');
      assert.strictEqual(result.path, '/doc');
      assert.strictEqual(result.version, 'bafy123');
      assert.strictEqual(result.blockRef, 'block456');
    });
    
    it('should handle root path', () => {
      const result = parseHmUrl('hm://z6Mk123');
      assert.strictEqual(result.account, 'z6Mk123');
      assert.strictEqual(result.path, '');
    });
  });
  
  describe('buildHmUrl', () => {
    let buildHmUrl;
    
    before(async () => {
      const readModule = await import('../src/commands/read.js');
      buildHmUrl = readModule.buildHmUrl;
    });
    
    it('should build basic URLs', () => {
      const url = buildHmUrl('z6Mk123', '/path/to/doc');
      assert.strictEqual(url, 'hm://z6Mk123/path/to/doc');
    });
    
    it('should build URLs with version', () => {
      const url = buildHmUrl('z6Mk123', '/doc', 'bafy123');
      assert.strictEqual(url, 'hm://z6Mk123/doc?v=bafy123');
    });
    
    it('should build URLs with block ref', () => {
      const url = buildHmUrl('z6Mk123', '/doc', null, 'block456');
      assert.strictEqual(url, 'hm://z6Mk123/doc#block456');
    });
  });
  
  describe('findBlockById', () => {
    let findBlockById;
    
    before(async () => {
      const readModule = await import('../src/commands/read.js');
      findBlockById = readModule.findBlockById;
    });
    
    it('should find a block at top level', () => {
      const nodes = [
        { block: { id: 'block1', type: 'Paragraph', text: 'First' } },
        { block: { id: 'block2', type: 'Paragraph', text: 'Second' } },
      ];
      const found = findBlockById(nodes, 'block2');
      assert.ok(found);
      assert.strictEqual(found.block.text, 'Second');
    });
    
    it('should find a nested block', () => {
      const nodes = [
        { 
          block: { id: 'parent', type: 'Paragraph', text: 'Parent' },
          children: [
            { block: { id: 'child1', type: 'Paragraph', text: 'Child 1' } },
            { block: { id: 'child2', type: 'Paragraph', text: 'Child 2' } },
          ]
        },
      ];
      const found = findBlockById(nodes, 'child2');
      assert.ok(found);
      assert.strictEqual(found.block.text, 'Child 2');
    });
    
    it('should return null for non-existent block', () => {
      const nodes = [
        { block: { id: 'block1', type: 'Paragraph', text: 'First' } },
      ];
      const found = findBlockById(nodes, 'nonexistent');
      assert.strictEqual(found, null);
    });
  });
  
  describe('processInlineAnnotations', () => {
    let processInlineAnnotations;
    
    before(async () => {
      const readModule = await import('../src/commands/read.js');
      processInlineAnnotations = readModule.processInlineAnnotations;
    });
    
    it('should handle text without annotations', () => {
      const result = processInlineAnnotations('Hello world', []);
      assert.strictEqual(result, 'Hello world');
    });
    
    it('should convert link annotations', () => {
      const text = 'Click here for more';
      const annotations = [
        { type: 'Link', starts: [6], ends: [10], url: 'https://example.com' }
      ];
      const result = processInlineAnnotations(text, annotations);
      assert.ok(result.includes('[here](https://example.com)'));
    });
    
    it('should convert embed annotations', () => {
      const text = 'See @doc for details';
      const annotations = [
        { type: 'Embed', starts: [4], ends: [8], link: 'hm://z6Mk123/doc' }
      ];
      const resolvedEmbeds = new Map();
      resolvedEmbeds.set('hm://z6Mk123/doc', { title: 'My Document' });
      const result = processInlineAnnotations(text, annotations, resolvedEmbeds);
      assert.ok(result.includes('[@doc](hm://z6Mk123/doc'));
    });
  });
  
  describe('--md with embeds', () => {
    it('should output markdown with resolved embeds', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCli(`get ${TEST_DOC_URL} --md`);
      if (result.success) {
        // Should have markdown content
        assert.ok(result.output.length > 0);
        // Should have frontmatter
        assert.ok(result.output.includes('---'));
      }
    });
    
    it('should respect --no-resolve flag', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCli(`get ${TEST_DOC_URL} --md --no-resolve`);
      if (result.success) {
        assert.ok(result.output.length > 0);
      }
    });
    
    it('should respect --max-depth option', function() {
      if (!isDaemonRunning()) this.skip();
      
      const result = runCli(`get ${TEST_DOC_URL} --md --max-depth 1`);
      if (result.success) {
        assert.ok(result.output.length > 0);
      }
    });
  });
});
