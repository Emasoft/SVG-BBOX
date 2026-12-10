#!/usr/bin/env node
/**
 * Browser Detection Verification Script
 *
 * WHY: This script is used by CI to verify that Chrome/Chromium browser
 * detection is working correctly on all platforms (Ubuntu, macOS, Windows).
 * Having this as a separate file avoids shell escaping issues with inline
 * node -e commands in GitHub Actions workflows.
 */

'use strict';

const { findBrowser, listBrowsers, isBrowserInstalled } = require('../lib/ensure-browser.cjs');

console.log('=== Browser Detection Verification ===');
console.log('Platform:', process.platform);
console.log('');

// WHY listBrowsers (TRDD-60I023AM): report every Chromium-family browser the
// one finder sees (Puppeteer's Chrome, Chrome, Chromium, Brave, Edge, ...),
// in the precedence order findBrowser() uses, instead of probing only
// Puppeteer's Chrome, system Chrome and system Chromium.
const browsers = listBrowsers();
console.log('Detected browsers:', browsers.length > 0 ? browsers.length : '✗ None');
for (const b of browsers) {
  console.log(`  - ${b.label} [${b.id}, ${b.source}]: ${b.path}`);
}

// WHY: Show which browser will actually be used
const browser = findBrowser();
console.log('');
console.log('Selected browser:', browser ? `${browser.label} (${browser.source})` : 'NONE');
if (browser) console.log('  Path:', browser.path);

// WHY: Fail CI if no browser is available
if (!isBrowserInstalled()) {
  console.error('');
  console.error('ERROR: No Chromium-family browser detected!');
  process.exit(1);
}

console.log('');
console.log('✓ Browser detection verification passed');
