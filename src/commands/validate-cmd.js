/**
 * Validation CLI commands
 */

import chalk from 'chalk';
import { readFileSync, existsSync } from 'fs';
import { validateDocument, validateJson, printValidationResults, parseHmUrl } from './validate.js';

/**
 * Setup validation commands
 */
export function setupValidateCommands(program) {
  const validate = program
    .command('validate')
    .description('Validate SHM documents for quality issues');
  
  // Validate a live document
  validate
    .command('doc <url>')
    .description('Validate a published SHM document')
    .option('--strict', 'Fail on warnings too')
    .action(async (url, options) => {
      try {
        const parsed = parseHmUrl(url);
        if (!parsed) {
          console.error(chalk.red('Invalid HM URL format'));
          process.exit(1);
        }
        
        const results = await validateDocument(parsed.account, parsed.path);
        const passed = printValidationResults(url, results);
        
        if (!passed) {
          process.exit(1);
        }
        if (options.strict && results.warnings.length > 0) {
          console.log(chalk.yellow('Strict mode: failing due to warnings'));
          process.exit(1);
        }
        
      } catch (error) {
        console.error(chalk.red('Validation failed:'), error.message);
        process.exit(1);
      }
    });
  
  // Validate a JSON file before publishing
  validate
    .command('json <file>')
    .description('Validate a JSON document file before publishing')
    .option('--strict', 'Fail on warnings too')
    .action(async (file, options) => {
      try {
        if (!existsSync(file)) {
          console.error(chalk.red(`File not found: ${file}`));
          process.exit(1);
        }
        
        const content = readFileSync(file, 'utf-8');
        const results = validateJson(content);
        const passed = printValidationResults(file, results);
        
        if (!passed) {
          process.exit(1);
        }
        if (options.strict && results.warnings.length > 0) {
          console.log(chalk.yellow('Strict mode: failing due to warnings'));
          process.exit(1);
        }
        
      } catch (error) {
        console.error(chalk.red('Validation failed:'), error.message);
        process.exit(1);
      }
    });
  
  // Validate a site (all pages from an account)
  validate
    .command('site <account>')
    .description('Validate all pages from an account')
    .option('--strict', 'Fail on warnings too')
    .action(async (account, options) => {
      try {
        // Clean account if it's a URL
        if (account.startsWith('hm://')) {
          const parsed = parseHmUrl(account);
          account = parsed.account;
        }
        
        const { createClient } = await import('../grpc-client.js');
        const clients = await createClient();
        
        // List all documents from this account
        const listing = await clients.documents.listDirectory(account, '', true);
        
        const allPaths = [''];  // Home page
        if (listing.documents) {
          for (const doc of listing.documents) {
            if (doc.path) allPaths.push(doc.path);
          }
        }
        
        console.log(chalk.cyan(`\n🔍 Validating ${allPaths.length} pages from ${account.substring(0, 12)}...\n`));
        
        let totalIssues = 0;
        let totalWarnings = 0;
        let failedPages = [];
        
        for (const path of allPaths) {
          const url = `hm://${account}${path ? '/' + path : ''}`;
          const results = await validateDocument(account, path);
          
          totalIssues += results.issues.length;
          totalWarnings += results.warnings.length;
          
          if (results.issues.length > 0) {
            failedPages.push({ path: path || '/', issues: results.issues });
            printValidationResults(url, results);
          } else if (results.warnings.length > 0 && options.strict) {
            failedPages.push({ path: path || '/', warnings: results.warnings });
            printValidationResults(url, results);
          } else {
            console.log(chalk.green(`   ✓ ${path || '/'} (${results.blockCount} blocks)`));
          }
        }
        
        console.log(chalk.cyan('\n📊 Summary:'));
        console.log(`   Pages validated: ${allPaths.length}`);
        console.log(`   Issues: ${totalIssues}`);
        console.log(`   Warnings: ${totalWarnings}`);
        
        if (failedPages.length > 0) {
          console.log(chalk.red(`\n   ❌ ${failedPages.length} page(s) need attention\n`));
          process.exit(1);
        } else {
          console.log(chalk.green('\n   ✅ All pages passed validation\n'));
        }
        
      } catch (error) {
        console.error(chalk.red('Validation failed:'), error.message);
        process.exit(1);
      }
    });
  
  // Add pre-publish validation wrapper
  program
    .command('publish-safe <keyName> <jsonFile>')
    .description('Validate and publish a JSON document (fails on issues)')
    .option('--url <url>', 'Target URL for update (if updating existing doc)')
    .option('--strict', 'Fail on warnings too')
    .action(async (keyName, jsonFile, options) => {
      try {
        console.log(chalk.cyan('\n🔍 Pre-publish validation...\n'));
        
        if (!existsSync(jsonFile)) {
          console.error(chalk.red(`File not found: ${jsonFile}`));
          process.exit(1);
        }
        
        const content = readFileSync(jsonFile, 'utf-8');
        const results = validateJson(content);
        const passed = printValidationResults(jsonFile, results);
        
        if (!passed) {
          console.log(chalk.red('\n❌ Validation failed - not publishing\n'));
          process.exit(1);
        }
        
        if (options.strict && results.warnings.length > 0) {
          console.log(chalk.red('\n❌ Strict mode: warnings present - not publishing\n'));
          process.exit(1);
        }
        
        console.log(chalk.green('✅ Validation passed!\n'));
        console.log(chalk.cyan('📤 Publishing...\n'));
        
        // Import and call the publish function
        const { createFromJson, updateFromJson } = await import('./write.js');
        
        if (options.url) {
          await updateFromJson(keyName, jsonFile, options.url);
        } else {
          await createFromJson(keyName, jsonFile);
        }
        
        console.log(chalk.green('\n✅ Published successfully!\n'));
        
      } catch (error) {
        console.error(chalk.red('Publish failed:'), error.message);
        process.exit(1);
      }
    });
}
