/**
 * molt-shm - Seed Hypermedia CLI for AI Agents
 * 
 * 🦞 Easy read/write operations for molties!
 */

export { createClient, DaemonClient, DocumentsClient } from './grpc-client.js';
export { 
  DocumentBuilder, 
  parseMarkdown,
  BlockType,
  ChildrenType,
  AnnotationType,
  block,
  heading,
  paragraph,
  codeBlock,
  image,
  embed,
  annotation,
} from './document-builder.js';
