/**
 * Document Builder - Create properly structured SHM documents with ease
 * 
 * This is the core utility for AI agents to create valid Seed Hypermedia documents.
 * It handles the complexity of:
 * - Generating unique block IDs
 * - Building proper tree structure (content nested under headings)
 * - Creating lists with childrenType (not fake bullet chars)
 * - Generating correct change operations
 */

import { randomUUID } from 'crypto';

/**
 * Valid block types in Seed Hypermedia
 * CRITICAL: These are PascalCase! Using lowercase creates invalid documents.
 */
export const BlockType = {
  Paragraph: 'Paragraph',
  Heading: 'Heading',
  Code: 'Code',
  Math: 'Math',
  Image: 'Image',
  Video: 'Video',
  File: 'File',
  Button: 'Button',
  Embed: 'Embed',
  WebEmbed: 'WebEmbed',
  Nostr: 'Nostr',
  Query: 'Query',
  Group: 'Group',
  Link: 'Link',
};

/**
 * Children type for lists
 */
export const ChildrenType = {
  Group: 'Group',        // Default, no markers
  Ordered: 'Ordered',    // 1. 2. 3.
  Unordered: 'Unordered', // • • •
  Blockquote: 'Blockquote', // Quote styling
};

/**
 * Annotation types for text styling
 */
export const AnnotationType = {
  Bold: 'Bold',
  Italic: 'Italic',
  Underline: 'Underline',
  Strike: 'Strike',
  Code: 'Code',
  Link: 'Link',
};

/**
 * Generate a unique block ID
 */
function genBlockId() {
  return randomUUID().replace(/-/g, '').slice(0, 12);
}

/**
 * Create a text annotation span
 */
export function annotation(type, start, end, link = null) {
  const ann = {
    type,
    starts: [start],
    ends: [end],
  };
  if (link) ann.link = link;
  return ann;
}

/**
 * Create a block object
 */
export function block(type, text = '', options = {}) {
  const b = {
    id: options.id || genBlockId(),
    type,
    text,
  };
  
  if (options.link) b.link = options.link;
  if (options.attributes) b.attributes = options.attributes;
  if (options.annotations && options.annotations.length > 0) {
    b.annotations = options.annotations;
  }
  
  return b;
}

/**
 * Create a heading block
 */
export function heading(text, level = 1, options = {}) {
  return block(BlockType.Heading, text, {
    ...options,
    attributes: { ...options.attributes, level },
  });
}

/**
 * Create a paragraph block
 */
export function paragraph(text, options = {}) {
  return block(BlockType.Paragraph, text, options);
}

/**
 * Create a code block
 */
export function codeBlock(text, language = '', options = {}) {
  return block(BlockType.Code, text, {
    ...options,
    attributes: { ...options.attributes, language },
  });
}

/**
 * Create an image block
 */
export function image(url, name = '', options = {}) {
  return block(BlockType.Image, '', {
    ...options,
    attributes: { ...options.attributes, url, name },
  });
}

/**
 * Create an embed block (for embedding other SHM documents)
 */
export function embed(ref, options = {}) {
  return block(BlockType.Embed, '', {
    ...options,
    attributes: { ...options.attributes, ref },
  });
}

/**
 * DocumentBuilder - Fluent API for building documents
 * 
 * Example:
 *   const doc = new DocumentBuilder('My Document')
 *     .heading('Introduction')
 *       .paragraph('Welcome to my doc!')
 *       .paragraph('This is nested under the heading.')
 *     .heading('Steps')
 *       .orderedList([
 *         'First, do this',
 *         'Then, do that',
 *         'Finally, complete'
 *       ])
 *     .build();
 */
export class DocumentBuilder {
  constructor(title, icon = '') {
    this.metadata = { name: title };
    if (icon) this.metadata.icon = icon;
    
    this.rootBlocks = []; // Top-level blocks
    this.currentParent = null; // Current heading we're adding content under
    this.allBlocks = new Map(); // All blocks by ID
  }

  /**
   * Set document metadata
   */
  meta(key, value) {
    this.metadata[key] = value;
    return this;
  }

  /**
   * Add a heading (becomes the current parent for subsequent content)
   */
  heading(text, level = 1, options = {}) {
    const h = heading(text, level, options);
    h.children = [];
    
    this.allBlocks.set(h.id, h);
    this.rootBlocks.push(h);
    this.currentParent = h;
    
    return this;
  }

  /**
   * Add a paragraph under the current heading
   */
  paragraph(text, options = {}) {
    const p = paragraph(text, options);
    this.allBlocks.set(p.id, p);
    
    if (this.currentParent) {
      this.currentParent.children.push(p);
    } else {
      this.rootBlocks.push(p);
    }
    
    return this;
  }

  /**
   * Add a code block under the current heading
   */
  code(text, language = '', options = {}) {
    const c = codeBlock(text, language, options);
    this.allBlocks.set(c.id, c);
    
    if (this.currentParent) {
      this.currentParent.children.push(c);
    } else {
      this.rootBlocks.push(c);
    }
    
    return this;
  }

  /**
   * Add an ordered list (1. 2. 3.)
   * @param items Array of strings or block objects
   */
  orderedList(items, intro = null) {
    return this._addList(items, ChildrenType.Ordered, intro);
  }

  /**
   * Add an unordered list (bullets)
   * @param items Array of strings or block objects
   */
  bulletList(items, intro = null) {
    return this._addList(items, ChildrenType.Unordered, intro);
  }

  /**
   * Add a blockquote
   * @param items Array of strings or block objects
   */
  blockquote(items) {
    return this._addList(items, ChildrenType.Blockquote);
  }

  /**
   * Internal: Add a list with childrenType
   */
  _addList(items, childrenType, intro = null) {
    const parent = paragraph(intro || '', {
      attributes: { childrenType },
    });
    parent.children = [];
    
    for (const item of items) {
      const child = typeof item === 'string' 
        ? paragraph(item)
        : item;
      this.allBlocks.set(child.id, child);
      parent.children.push(child);
    }
    
    this.allBlocks.set(parent.id, parent);
    
    if (this.currentParent) {
      this.currentParent.children.push(parent);
    } else {
      this.rootBlocks.push(parent);
    }
    
    return this;
  }

  /**
   * Add an image
   */
  image(url, name = '', options = {}) {
    const img = image(url, name, options);
    this.allBlocks.set(img.id, img);
    
    if (this.currentParent) {
      this.currentParent.children.push(img);
    } else {
      this.rootBlocks.push(img);
    }
    
    return this;
  }

  /**
   * Add an embed (link to another SHM document)
   */
  embed(ref, options = {}) {
    const e = embed(ref, options);
    this.allBlocks.set(e.id, e);
    
    if (this.currentParent) {
      this.currentParent.children.push(e);
    } else {
      this.rootBlocks.push(e);
    }
    
    return this;
  }

  /**
   * Add raw block(s) under current parent
   */
  addBlock(b) {
    this.allBlocks.set(b.id, b);
    
    if (this.currentParent) {
      this.currentParent.children.push(b);
    } else {
      this.rootBlocks.push(b);
    }
    
    return this;
  }

  /**
   * Go back to adding content at root level (outside any heading)
   */
  root() {
    this.currentParent = null;
    return this;
  }

  /**
   * Build the document structure
   */
  build() {
    return {
      metadata: this.metadata,
      content: this._buildContent(this.rootBlocks),
    };
  }

  /**
   * Build content tree recursively
   */
  _buildContent(blocks) {
    return blocks.map(b => {
      const node = {
        block: {
          id: b.id,
          type: b.type,
          text: b.text || '',
        },
      };
      
      if (b.link) node.block.link = b.link;
      if (b.attributes) node.block.attributes = b.attributes;
      if (b.annotations) node.block.annotations = b.annotations;
      
      if (b.children && b.children.length > 0) {
        node.children = this._buildContent(b.children);
      }
      
      return node;
    });
  }

  /**
   * Generate change operations for creating this document
   */
  buildChanges() {
    const changes = [];
    
    // Set metadata
    for (const [key, value] of Object.entries(this.metadata)) {
      changes.push({
        set_metadata: { key, value: String(value) },
      });
    }
    
    // Create all blocks
    const allNodes = this._flattenWithParent(this.rootBlocks);
    
    for (const { block: b, parent, leftSibling } of allNodes) {
      // Replace block (creates block data)
      changes.push({
        replace_block: {
          id: b.id,
          type: b.type,
          text: b.text || '',
          link: b.link,
          attributes: b.attributes,
          annotations: b.annotations,
        },
      });
      
      // Move block (positions in tree)
      changes.push({
        move_block: {
          block_id: b.id,
          parent: parent || '',
          left_sibling: leftSibling || '',
        },
      });
    }
    
    return changes;
  }

  /**
   * Flatten blocks with parent/sibling info for change operations
   */
  _flattenWithParent(blocks, parentId = null) {
    const result = [];
    let prevId = null;
    
    for (const b of blocks) {
      result.push({
        block: b,
        parent: parentId,
        leftSibling: prevId,
      });
      prevId = b.id;
      
      if (b.children && b.children.length > 0) {
        result.push(...this._flattenWithParent(b.children, b.id));
      }
    }
    
    return result;
  }
}

/**
 * Parse markdown to document structure
 * Simple parser for common markdown patterns
 */
export function parseMarkdown(markdown) {
  const lines = markdown.split('\n');
  const builder = new DocumentBuilder('');
  
  let i = 0;
  let inCodeBlock = false;
  let codeContent = [];
  let codeLanguage = '';
  let inList = false;
  let listItems = [];
  let listType = null;
  
  // Check for frontmatter
  if (lines[0] === '---') {
    i = 1;
    while (i < lines.length && lines[i] !== '---') {
      const line = lines[i];
      const match = line.match(/^(\w+):\s*(.+)$/);
      if (match) {
        const [, key, value] = match;
        if (key === 'title' || key === 'name') {
          builder.meta('name', value.replace(/^["']|["']$/g, ''));
        } else {
          builder.meta(key, value.replace(/^["']|["']$/g, ''));
        }
      }
      i++;
    }
    i++; // Skip closing ---
  }
  
  function flushList() {
    if (listItems.length > 0) {
      if (listType === 'ordered') {
        builder.orderedList(listItems);
      } else {
        builder.bulletList(listItems);
      }
      listItems = [];
      listType = null;
      inList = false;
    }
  }
  
  function flushCode() {
    if (codeContent.length > 0) {
      builder.code(codeContent.join('\n'), codeLanguage);
      codeContent = [];
      codeLanguage = '';
      inCodeBlock = false;
    }
  }
  
  while (i < lines.length) {
    const line = lines[i];
    
    // Code block
    if (line.startsWith('```')) {
      if (inCodeBlock) {
        flushCode();
      } else {
        flushList();
        inCodeBlock = true;
        codeLanguage = line.slice(3).trim();
      }
      i++;
      continue;
    }
    
    if (inCodeBlock) {
      codeContent.push(line);
      i++;
      continue;
    }
    
    // Heading
    const headingMatch = line.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch) {
      flushList();
      const level = headingMatch[1].length;
      const text = headingMatch[2];
      
      // H1 without title? Use as title
      if (level === 1 && !builder.metadata.name) {
        builder.meta('name', text);
      }
      
      builder.heading(text, level);
      i++;
      continue;
    }
    
    // Ordered list item
    const olMatch = line.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      if (listType === 'unordered') flushList();
      listType = 'ordered';
      inList = true;
      listItems.push(olMatch[1]);
      i++;
      continue;
    }
    
    // Unordered list item
    const ulMatch = line.match(/^[-*]\s+(.+)$/);
    if (ulMatch) {
      if (listType === 'ordered') flushList();
      listType = 'unordered';
      inList = true;
      listItems.push(ulMatch[1]);
      i++;
      continue;
    }
    
    // Blockquote
    if (line.startsWith('> ')) {
      flushList();
      builder.blockquote([line.slice(2)]);
      i++;
      continue;
    }
    
    // Empty line
    if (!line.trim()) {
      flushList();
      i++;
      continue;
    }
    
    // Regular paragraph
    flushList();
    builder.paragraph(line);
    i++;
  }
  
  flushList();
  flushCode();
  
  return builder.build();
}

export default DocumentBuilder;
