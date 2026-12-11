#!/usr/bin/env bun
/* global Bun */
/**
 * Bun Build Script for SVG-BBOX — EXPERIMENTAL, NOT USED
 *
 * Kept only as a record of why Bun.build() cannot build this UMD source:
 * its output leaves `window.SvgVisualBBox` undefined (see the comment in
 * build() below). No package.json script runs this file: the build:dev,
 * build:watch and build:bun scripts that did were removed (TRDD-DIRSYN6U).
 * The real build is `npm run build` (scripts/build-min.cjs, Terser).
 *
 * Manual use, for experiments only (writes SvgVisualBBox.min.js — restore it
 * with `npm run build` afterwards):
 *   bun run build.js          # Production build
 *   bun run build.js --dev    # Development build (no minification)
 *   bun run build.js --watch  # Watch mode for development
 *
 * Based on: BUN_MIGRATION_GUIDE.md (SVG-MATRIX v1.2.0 migration)
 */

import { existsSync, readFileSync, statSync, watch } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

// ES module __dirname equivalent
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Configuration
const SOURCE_FILE = join(__dirname, 'SvgVisualBBox.js');
const OUTPUT_FILE = join(__dirname, 'SvgVisualBBox.min.js');
const isWatch = process.argv.includes('--watch');
const isDev = process.argv.includes('--dev');

/**
 * Get version from package.json
 */
function getVersion() {
  try {
    const pkg = JSON.parse(readFileSync(join(__dirname, 'package.json'), 'utf-8'));
    return pkg.version;
  } catch {
    return '1.1.1';
  }
}

/**
 * Format file size for display
 * @param {number} bytes - File size in bytes
 * @returns {string} Formatted size in KB
 */
function formatSize(bytes) {
  return (bytes / 1024).toFixed(1);
}

/**
 * Build the minified bundle using Bun.build() API
 */
async function build() {
  const startTime = Date.now();
  const version = getVersion();

  console.log('Building minified SvgVisualBBox.js for CDN...\n');

  // Check source file exists
  if (!existsSync(SOURCE_FILE)) {
    console.error(`Source file not found: ${SOURCE_FILE}`);
    process.exit(1);
  }

  try {
    // ⚠️ DO NOT USE Bun.build() FOR THIS UMD SOURCE ⚠️
    //
    // Why: SvgVisualBBox.js is a hand-authored UMD module that browsers
    // load via <script src="SvgVisualBBox.min.js"> and side-effects
    // `window.SvgVisualBBox = factory()`. Bun.build() always wraps the
    // entry in its own internal CJS-style scope (`{exports:{}}`) before
    // running it, which makes the UMD's runtime check
    // `typeof module === 'object' && module.exports` succeed and take
    // the CJS branch (`e.exports = c()`) — the global-assignment branch
    // (`root.SvgVisualBBox = factory()`) never runs. The result is a
    // valid-looking minified file in which `window.SvgVisualBBox` ends
    // up undefined. Confirmed empirically against Bun 1.3.13 with
    // `format: 'iife'`, `target: 'browser'`, every combination tried.
    //
    // The legacy Terser path (`scripts/build-min.cjs`) minifies the
    // source byte-for-byte without inserting any module wrapper, which
    // preserves the UMD's three-way detection (AMD / CJS / global) and
    // the `<script>` tag works as designed. The CDN release pipeline
    // therefore runs the Terser script via `npm run build`.
    //
    // Re-evaluate this choice when Bun grows a real `globalName`
    // option (esbuild has one) or when its bundler stops wrapping IIFE
    // entries in synthetic CJS scopes. Until then, do NOT switch back.
    const result = await Bun.build({
      entrypoints: [SOURCE_FILE],
      outdir: __dirname,
      naming: 'SvgVisualBBox.min.js',
      minify: !isDev,
      sourcemap: isDev ? 'inline' : 'none',
      target: 'browser',
      // Keep as single file, don't split
      splitting: false,
      // Banner with version and license
      banner: `/*! SvgVisualBBox.js v${version} | MIT License | https://github.com/Emasoft/SVG-BBOX */`,
      // Define compile-time constants
      define: {
        'process.env.NODE_ENV': isDev ? '"development"' : '"production"'
      }
    });

    if (!result.success) {
      console.error('Build failed:');
      result.logs.forEach((/** @type {unknown} */ log) => console.error(log));
      process.exit(1);
    }

    // Get file sizes for comparison
    const originalSize = statSync(SOURCE_FILE).size;
    const minifiedSize = statSync(OUTPUT_FILE).size;
    const reduction = ((1 - minifiedSize / originalSize) * 100).toFixed(1);
    const elapsed = Date.now() - startTime;

    // Report results
    console.log('Bundle sizes:');
    console.log('-'.repeat(45));
    console.log(`  SvgVisualBBox.js (original)     ${formatSize(originalSize)} KB`);
    console.log(`  SvgVisualBBox.min.js (minified) ${formatSize(minifiedSize)} KB`);
    console.log('-'.repeat(45));
    console.log(`  Reduction: ${reduction}%`);
    console.log(`\nBuild completed in ${elapsed}ms`);

    console.log(`\nOutput: ${OUTPUT_FILE}`);
    console.log('\nCDN URLs after publishing:');
    console.log('   unpkg:    https://unpkg.com/svg-bbox@latest/SvgVisualBBox.min.js');
    console.log('   jsdelivr: https://cdn.jsdelivr.net/npm/svg-bbox@latest/SvgVisualBBox.min.js');

    return true;
  } catch (error) {
    console.error('Build error:', error);
    process.exit(1);
  }
}

// Main execution
await build();

// Watch mode
if (isWatch) {
  console.log('\nWatching for changes in SvgVisualBBox.js ...');

  watch(SOURCE_FILE, async (eventType) => {
    if (eventType === 'change') {
      console.log('\nFile changed, rebuilding...');
      await build();
    }
  });

  // Keep process alive
  process.stdin.resume();
}
