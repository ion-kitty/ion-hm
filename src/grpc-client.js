/**
 * gRPC client for Seed Hypermedia daemon
 * Provides access to Documents and Daemon APIs
 */

import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Proto paths - assumes proto files are copied to the package
const PROTO_DIR = process.env.SEED_PROTO_DIR || join(__dirname, '..', 'proto');

/**
 * Create a gRPC client for the Seed daemon
 */
export async function createClient(daemonUrl = 'localhost:55002') {
  // For now, we'll use direct JSON-RPC style calls via grpcurl
  // This is simpler and doesn't require proto compilation
  return {
    daemon: new DaemonClient(daemonUrl),
    documents: new DocumentsClient(daemonUrl),
    contacts: new ContactsClient(daemonUrl),
    subscriptions: new SubscriptionsClient(daemonUrl),
    resources: new ResourcesClient(daemonUrl),
  };
}

/**
 * Execute grpcurl command and return parsed response
 */
async function grpcCall(daemonUrl, service, method, data = null) {
  const { spawn } = await import('child_process');
  
  // Find grpcurl
  const grpcurlPath = process.env.GRPCURL_PATH || '/tmp/grpcurl';
  
  const args = ['-plaintext'];
  if (data) {
    args.push('-d', '@'); // Read from stdin
  }
  args.push(daemonUrl, `${service}/${method}`);
  
  return new Promise((resolve, reject) => {
    const proc = spawn(grpcurlPath, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    
    let stdout = '';
    let stderr = '';
    
    proc.stdout.on('data', (chunk) => { stdout += chunk; });
    proc.stderr.on('data', (chunk) => { stderr += chunk; });
    
    proc.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`gRPC error: ${stderr || stdout}`));
        return;
      }
      
      if (stdout.trim()) {
        try {
          resolve(JSON.parse(stdout));
        } catch (e) {
          resolve({ raw: stdout });
        }
      } else {
        resolve({});
      }
    });
    
    proc.on('error', (err) => {
      reject(new Error(`Failed to run grpcurl: ${err.message}`));
    });
    
    // Write data to stdin
    if (data) {
      proc.stdin.write(JSON.stringify(data));
      proc.stdin.end();
    }
  });
}

/**
 * Normalize field names from protobuf JSON (camelCase) to snake_case
 */
function normalizeKeys(obj) {
  if (obj === null || typeof obj !== 'object') return obj;
  
  if (Array.isArray(obj)) {
    return obj.map(normalizeKeys);
  }
  
  const result = {};
  for (const [key, value] of Object.entries(obj)) {
    // Convert camelCase to snake_case
    const snakeKey = key.replace(/([A-Z])/g, '_$1').toLowerCase();
    // Also keep original for compatibility
    result[key] = normalizeKeys(value);
    if (key !== snakeKey) {
      result[snakeKey] = normalizeKeys(value);
    }
  }
  return result;
}

/**
 * Daemon API client
 */
class DaemonClient {
  constructor(daemonUrl) {
    this.url = daemonUrl;
    this.service = 'com.seed.daemon.v1alpha.Daemon';
  }

  async getInfo() {
    const result = await grpcCall(this.url, this.service, 'GetInfo');
    return normalizeKeys(result);
  }

  async genMnemonic(wordCount = 12) {
    const result = await grpcCall(this.url, this.service, 'GenMnemonic', { wordCount: wordCount });
    return normalizeKeys(result);
  }

  async registerKey(mnemonic, name, passphrase = '') {
    const result = await grpcCall(this.url, this.service, 'RegisterKey', {
      mnemonic: Array.isArray(mnemonic) ? mnemonic : mnemonic.split(' '),
      name,
      passphrase,
    });
    return normalizeKeys(result);
  }

  async listKeys() {
    const result = await grpcCall(this.url, this.service, 'ListKeys');
    return normalizeKeys(result);
  }

  async updateKey(currentName, newName) {
    const result = await grpcCall(this.url, this.service, 'UpdateKey', {
      currentName,
      newName,
    });
    return normalizeKeys(result);
  }

  async deleteKey(name) {
    const result = await grpcCall(this.url, this.service, 'DeleteKey', { name });
    return normalizeKeys(result);
  }

  async signData(keyName, data) {
    // data should be base64-encoded
    const result = await grpcCall(this.url, this.service, 'SignData', {
      signingKeyName: keyName,
      data,
    });
    return normalizeKeys(result);
  }

  async forceSync() {
    const result = await grpcCall(this.url, this.service, 'ForceSync');
    return normalizeKeys(result);
  }
}

/**
 * Documents API client
 */
class DocumentsClient {
  constructor(daemonUrl) {
    this.url = daemonUrl;
    this.service = 'com.seed.documents.v3alpha.Documents';
  }

  async getDocument(account, path = '', version = '') {
    const result = await grpcCall(this.url, this.service, 'GetDocument', {
      account,
      path,
      version,
    });
    return normalizeKeys(result);
  }

  async getDocumentInfo(account, path = '') {
    const result = await grpcCall(this.url, this.service, 'GetDocumentInfo', {
      account,
      path,
    });
    return normalizeKeys(result);
  }

  async listDirectory(account, directoryPath = '', recursive = false) {
    const result = await grpcCall(this.url, this.service, 'ListDirectory', {
      account,
      directoryPath,
      recursive,
    });
    return normalizeKeys(result);
  }

  async listAccounts() {
    const result = await grpcCall(this.url, this.service, 'ListAccounts');
    return normalizeKeys(result);
  }

  async getAccount(id) {
    const result = await grpcCall(this.url, this.service, 'GetAccount', { id });
    return normalizeKeys(result);
  }

  async createDocumentChange(options) {
    const { account, path, baseVersion, changes, keyName, capability, timestamp, visibility } = options;
    const result = await grpcCall(this.url, this.service, 'CreateDocumentChange', {
      account,
      path: path || '',
      baseVersion: baseVersion || '',
      changes,
      signingKeyName: keyName,
      capability: capability || '',
      timestamp,
      visibility,
    });
    return normalizeKeys(result);
  }

  async updateProfile(account, profile, keyName) {
    const result = await grpcCall(this.url, this.service, 'UpdateProfile', {
      account,
      profile,
      signingKeyName: keyName,
    });
    return normalizeKeys(result);
  }

  async createRef(options) {
    const { account, path, target, keyName, capability, timestamp, generation } = options;
    const result = await grpcCall(this.url, this.service, 'CreateRef', {
      account,
      path: path || '',
      target,
      signingKeyName: keyName,
      capability: capability || '',
      timestamp,
      generation,
    });
    return normalizeKeys(result);
  }

  async listDocumentChanges(account, path, version) {
    const result = await grpcCall(this.url, this.service, 'ListDocumentChanges', {
      account,
      path,
      version,
    });
    return normalizeKeys(result);
  }

  async getRef(id) {
    const result = await grpcCall(this.url, this.service, 'GetRef', { id });
    return normalizeKeys(result);
  }

  async deleteDocument(account, path, keyName, capability) {
    const result = await grpcCall(this.url, this.service, 'DeleteDocument', {
      account,
      path: path || '',
      signingKeyName: keyName,
      capability: capability || '',
    });
    return normalizeKeys(result);
  }
}

/**
 * Contacts API client (part of Documents service)
 */
class ContactsClient {
  constructor(daemonUrl) {
    this.url = daemonUrl;
    this.service = 'com.seed.documents.v3alpha.Documents';
  }

  async listContacts(account) {
    const result = await grpcCall(this.url, this.service, 'ListContacts', { account });
    return normalizeKeys(result);
  }

  async getContact(account, subject) {
    const result = await grpcCall(this.url, this.service, 'GetContact', { account, subject });
    return normalizeKeys(result);
  }

  async createContact(account, keyName, subject, name) {
    const result = await grpcCall(this.url, this.service, 'CreateContact', {
      account,
      signingKeyName: keyName,
      subject,
      name,
    });
    return normalizeKeys(result);
  }

  async updateContact(id, name) {
    const result = await grpcCall(this.url, this.service, 'UpdateContact', { id, name });
    return normalizeKeys(result);
  }

  async deleteContact(id) {
    const result = await grpcCall(this.url, this.service, 'DeleteContact', { id });
    return normalizeKeys(result);
  }
}

/**
 * Subscriptions API client
 */
class SubscriptionsClient {
  constructor(daemonUrl) {
    this.url = daemonUrl;
    this.service = 'com.seed.activity.v1alpha.Subscriptions';
  }

  async listSubscriptions() {
    const result = await grpcCall(this.url, this.service, 'ListSubscriptions', {});
    return normalizeKeys(result);
  }

  async subscribe(account, path = '', recursive = true) {
    const result = await grpcCall(this.url, this.service, 'Subscribe', {
      account,
      path,
      recursive,
    });
    return normalizeKeys(result);
  }

  async unsubscribe(account, path = '') {
    const result = await grpcCall(this.url, this.service, 'Unsubscribe', {
      account,
      path,
    });
    return normalizeKeys(result);
  }
}

/**
 * Resources API client - for pushing/syncing with peers
 */
class ResourcesClient {
  constructor(daemonUrl) {
    this.url = daemonUrl;
    this.service = 'com.seed.documents.v3alpha.Resources';
  }

  async pushToPeer(options) {
    const { addrs, resources, recursive = false } = options;
    const result = await grpcCall(this.url, this.service, 'PushResourcesToPeer', {
      addrs,
      resources,
      recursive,
    });
    return normalizeKeys(result);
  }

  async pullFromPeer(options) {
    const { addrs, resources, recursive = false } = options;
    const result = await grpcCall(this.url, this.service, 'PullResourcesFromPeer', {
      addrs,
      resources,
      recursive,
    });
    return normalizeKeys(result);
  }
}

export { DaemonClient, DocumentsClient, ContactsClient, SubscriptionsClient, ResourcesClient };
