/**
 * Validation commands for SHM documents
 * Catches common quality issues before they become problems
 */

import { createClient } from '../grpc-client.js';

/**
 * Parse hm:// URL into account and path
 */
export function parseHmUrl(url) {
  // hm://z6Mk.../path/to/doc or just z6Mk.../path
  let cleanUrl = url.trim();
  if (cleanUrl.startsWith('hm://')) {
    cleanUrl = cleanUrl.substring(5);
  }
  
  // Handle query params and fragments
  const hashIdx = cleanUrl.indexOf('#');
  if (hashIdx !== -1) cleanUrl = cleanUrl.substring(0, hashIdx);
  
  const queryIdx = cleanUrl.indexOf('?');
  if (queryIdx !== -1) cleanUrl = cleanUrl.substring(0, queryIdx);
  
  // Split into account/path
  const firstSlash = cleanUrl.indexOf('/');
  if (firstSlash === -1) {
    return { account: cleanUrl, path: '' };
  }
  
  return {
    account: cleanUrl.substring(0, firstSlash),
    path: cleanUrl.substring(firstSlash)  // keep leading slash for gRPC
  };
}

// URL patterns that should be links, not plain text
const URL_PATTERNS = [
  /https?:\/\/[^\s)]+/gi,          // HTTP/HTTPS URLs (not ending in parenthesis)
  /github\.com\/[^\s)]+/gi,        // GitHub references
  /hm:\/\/[^\s)]+/gi,              // HM URLs in plain text
  /\b[\w.-]+\.(com|org|io|dev|net|ai)\b/gi,  // Bare domains
];

// Patterns to SKIP - these are examples/placeholders, not real URLs
const SKIP_PATTERNS = [
  /hm:\/\/account/i,               // Example account placeholder
  /hm:\/\/z6Mk\.\.\./i,            // Truncated example
  /hm:\/\/YOUR_/i,                 // Placeholder template
  /YOUR_ACCOUNT_ID/i,              // Placeholder template (in any URL)
  /example\.com/i,                 // Example domain
  /your-?path/i,                   // Template placeholder
  /https:\/\/\.\.\./i,             // Ellipsis placeholder
];

// Patterns that suggest something should be a link
const SHOULD_LINK_PATTERNS = [
  /see\s+["`']?(\w+)["`']?\s+(?:page|section|document)/gi,  // "see X page"
  /in\s+the\s+["`']?(\w+)["`']?\s+(?:page|section|document)/gi,  // "in the X page"
];

/**
 * Recursively extract all blocks from content
 * Each block gets a `hasChildren` flag to identify list containers
 */
function extractAllBlocks(content, blocks = []) {
  if (!content) return blocks;
  
  for (const item of content) {
    if (item.block) {
      // Add hasChildren flag to identify list containers
      const block = { ...item.block, hasChildren: !!(item.children && item.children.length > 0) };
      blocks.push(block);
    }
    if (item.children) {
      extractAllBlocks(item.children, blocks);
    }
  }
  return blocks;
}

/**
 * Check if a block has a link annotation at the given position
 */
function hasLinkAnnotation(block, startPos, endPos) {
  if (!block.annotations) return false;
  
  return block.annotations.some(ann => {
    if (ann.type !== 'Link') return false;
    const annStart = ann.starts?.[0] ?? 0;
    const annEnd = ann.ends?.[0] ?? 0;
    // Check if there's significant overlap (within 5 chars tolerance for edge cases)
    // A link that starts at or before URL start and ends close to URL end is valid
    const startsOk = annStart <= startPos + 2;
    const endsOk = annEnd >= endPos - 5;  // Allow small tolerance for off-by-few errors
    return startsOk && endsOk;
  });
}

/**
 * Validate a single document
 */
export async function validateDocument(account, path = '') {
  const clients = await createClient();
  const client = clients.documents;
  
  const issues = [];
  const warnings = [];
  
  try {
    const doc = await client.getDocument(account, path);
    
    if (!doc.content || doc.content.length === 0) {
      issues.push({ type: 'empty', message: 'Document has no content' });
      return { issues, warnings, blockCount: 0 };
    }
    
    const allBlocks = extractAllBlocks(doc.content);
    const blockCount = allBlocks.length;
    
    // Check block count threshold
    if (blockCount < 10) {
      warnings.push({ 
        type: 'low-content', 
        message: `Only ${blockCount} blocks (consider adding more content)` 
      });
    } else if (blockCount < 20) {
      warnings.push({ 
        type: 'sparse', 
        message: `${blockCount} blocks (threshold is 20+)` 
      });
    }
    
    // Check for invalid block types (lowercase instead of PascalCase)
    // Also check for empty text in text-bearing blocks
    const textBearingTypes = ['Paragraph', 'Heading', 'Code'];
    for (const block of allBlocks) {
      if (block.type && block.type[0] === block.type[0].toLowerCase()) {
        issues.push({
          type: 'invalid-block-type',
          message: `Block type "${block.type}" should be PascalCase (e.g., "${block.type[0].toUpperCase()}${block.type.slice(1)}")`,
          blockId: block.id
        });
      }
      
      // Check for empty text in blocks that should have text
      // Skip paragraphs with children (these are list containers, which are valid empty)
      if (textBearingTypes.includes(block.type) && !block.text) {
        // List containers: empty paragraphs that serve as bullet list parents
        const isListContainer = block.type === 'Paragraph' && block.hasChildren;
        if (!isListContainer) {
          issues.push({
            type: 'empty-text',
            message: `${block.type} block has no text content`,
            blockId: block.id
          });
        }
      }
    }
    
    // Check for plain-text URLs that should be links
    // Skip Code blocks - URLs in code examples are fine as plain text
    for (const block of allBlocks) {
      if (!block.text) continue;
      if (block.type === 'Code') continue; // Skip code blocks
      
      for (const pattern of URL_PATTERNS) {
        pattern.lastIndex = 0; // Reset regex state
        let match;
        while ((match = pattern.exec(block.text)) !== null) {
          const startPos = match.index;
          const endPos = match.index + match[0].length;
          
          // Only flag if not already a link and not a placeholder/example
          if (!hasLinkAnnotation(block, startPos, endPos)) {
            const matchedUrl = match[0];
            const isPlaceholder = SKIP_PATTERNS.some(p => p.test(matchedUrl));
            
            if (!isPlaceholder) {
              issues.push({
                type: 'unlinked-url',
                message: `Plain text URL "${matchedUrl}" should be a clickable link`,
                blockId: block.id,
                text: block.text.substring(Math.max(0, startPos - 20), endPos + 20)
              });
            }
          }
        }
      }
    }
    
    // Check for embeds with valid refs
    for (const block of allBlocks) {
      if (block.type === 'Embed' && block.attributes?.ref) {
        const ref = block.attributes.ref;
        if (!ref.startsWith('hm://')) {
          issues.push({
            type: 'invalid-embed-ref',
            message: `Embed ref "${ref}" should start with hm://`,
            blockId: block.id
          });
        }
      }
    }
    
    // Check for content suggesting links are needed
    for (const block of allBlocks) {
      if (!block.text) continue;
      
      for (const pattern of SHOULD_LINK_PATTERNS) {
        pattern.lastIndex = 0;
        let match;
        while ((match = pattern.exec(block.text)) !== null) {
          warnings.push({
            type: 'missing-internal-link',
            message: `"${match[0]}" suggests a link should be added to "${match[1]}"`,
            blockId: block.id
          });
        }
      }
    }
    
    return { issues, warnings, blockCount };
    
  } catch (error) {
    if (error.message?.includes('not found')) {
      issues.push({ type: 'not-found', message: 'Document not found' });
    } else {
      issues.push({ type: 'error', message: error.message });
    }
    return { issues, warnings, blockCount: 0 };
  }
}

/**
 * Validate a JSON file before publishing
 */
export function validateJson(jsonContent) {
  const issues = [];
  const warnings = [];
  
  let doc;
  try {
    doc = typeof jsonContent === 'string' ? JSON.parse(jsonContent) : jsonContent;
  } catch (e) {
    issues.push({ type: 'invalid-json', message: 'Failed to parse JSON' });
    return { issues, warnings, blockCount: 0 };
  }
  
  if (!doc.content || !Array.isArray(doc.content)) {
    issues.push({ type: 'no-content', message: 'Document has no content array' });
    return { issues, warnings, blockCount: 0 };
  }
  
  const allBlocks = extractAllBlocks(doc.content);
  const blockCount = allBlocks.length;
  
  if (blockCount < 20) {
    warnings.push({ 
      type: 'low-content', 
      message: `Only ${blockCount} blocks (threshold is 20+)` 
    });
  }
  
  // Check block types and empty text
  const textBearingTypes = ['Paragraph', 'Heading', 'Code'];
  for (const block of allBlocks) {
    if (block.type && block.type[0] === block.type[0].toLowerCase()) {
      issues.push({
        type: 'invalid-block-type',
        message: `Block type "${block.type}" should be PascalCase`,
        blockId: block.id
      });
    }
    
    // Check for empty text in blocks that should have text
    if (textBearingTypes.includes(block.type) && !block.text) {
      issues.push({
        type: 'empty-text',
        message: `${block.type} block has no text content (is "text" inside "block"?)`,
        blockId: block.id
      });
    }
  }
  
  // Check for plain-text URLs (skip Code blocks)
  for (const block of allBlocks) {
    if (!block.text) continue;
    if (block.type === 'Code') continue; // Skip code blocks
    
    for (const pattern of URL_PATTERNS) {
      pattern.lastIndex = 0;
      let match;
      while ((match = pattern.exec(block.text)) !== null) {
        const startPos = match.index;
        const endPos = match.index + match[0].length;
        
        if (!hasLinkAnnotation(block, startPos, endPos)) {
          const matchedUrl = match[0];
          const isPlaceholder = SKIP_PATTERNS.some(p => p.test(matchedUrl));
          
          if (!isPlaceholder) {
            issues.push({
              type: 'unlinked-url',
              message: `Plain text URL "${matchedUrl}" should be a clickable link`,
              text: block.text.substring(Math.max(0, startPos - 20), endPos + 20)
            });
          }
        }
      }
    }
  }
  
  return { issues, warnings, blockCount };
}

/**
 * Print validation results
 */
export function printValidationResults(url, results) {
  const { issues, warnings, blockCount } = results;
  
  console.log(`\n📋 Validating: ${url}`);
  console.log(`   Blocks: ${blockCount}`);
  
  if (issues.length === 0 && warnings.length === 0) {
    console.log('   ✅ No issues found\n');
    return true;
  }
  
  if (issues.length > 0) {
    console.log(`\n   ❌ Issues (${issues.length}):`);
    for (const issue of issues) {
      console.log(`      • [${issue.type}] ${issue.message}`);
      if (issue.text) {
        console.log(`        Context: "...${issue.text}..."`);
      }
    }
  }
  
  if (warnings.length > 0) {
    console.log(`\n   ⚠️  Warnings (${warnings.length}):`);
    for (const warning of warnings) {
      console.log(`      • [${warning.type}] ${warning.message}`);
    }
  }
  
  console.log('');
  return issues.length === 0;
}
