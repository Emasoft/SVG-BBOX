/**
 * Integration Tests for sbb-inkscape-svg2png.cjs
 *
 * Tests the Inkscape-based SVG to PNG conversion tool.
 * These tests require Inkscape to be installed on the system.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { CLI_TIMEOUT_MS } from '../../config/timeouts.js';
import { isInkscapeRunning } from '../helpers/inkscape-running.js';

const execFilePromise = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SVG2PNG_PATH = path.join(__dirname, '../../sbb-inkscape-svg2png.cjs');
const FIXTURES_DIR = path.join(__dirname, '../fixtures');
const TEMP_DIR = path.join(__dirname, '../.tmp-inkscape-svg2png-tests');

// WHY gate on a RUNNING Inkscape, not an installed one: with 10 000+ fonts a
// cold Inkscape start takes minutes, so tests that launch it run only when
// Inkscape is already running (owner order, 2026-12-10). See
// tests/helpers/inkscape-running.js — the gate never launches Inkscape.
const INKSCAPE_RUNNING = isInkscapeRunning();

// INKSCAPE_EXEC_TIMEOUT: Timeout for Inkscape-based operations
const INKSCAPE_EXEC_TIMEOUT = CLI_TIMEOUT_MS * 4;

// Check if Inkscape is available WITHOUT launching it.
// WHY: `inkscape --version` is slow on macOS power-user setups (10k+ fonts
// → 30-60s cold start to build font cache). Under parallel test load that
// easily exceeds any timeout, producing false negatives that skip the
// entire test file even though Inkscape is fully installed.
// WHY check filesystem paths in addition to PATH: macOS users routinely
// install Inkscape as an .app bundle (/Applications/Inkscape.app/...)
// without adding the binary to $PATH. We mirror the path list that
// sbb-inkscape-getbbox.cjs uses for actual invocation, with macOS .app
// bundle first since that's the most common install location.
async function checkInkscapeAvailable() {
  try {
    await execFilePromise('which', ['inkscape'], { timeout: 5000 });
    return true;
  } catch {
    // Fall through to filesystem check.
  }
  const commonPaths = [
    '/Applications/Inkscape.app/Contents/MacOS/inkscape', // macOS .app bundle
    '/opt/homebrew/bin/inkscape', // macOS Homebrew ARM
    '/usr/local/bin/inkscape', // macOS Homebrew Intel / generic Linux
    '/usr/bin/inkscape', // Linux distro packages
    'C:\\Program Files\\Inkscape\\bin\\inkscape.exe' // Windows
  ];
  return commonPaths.some((p) => fs.existsSync(p));
}

// Helper to run sbb-inkscape-svg2png
async function runSvg2Png(inputSvg, args = []) {
  const inputPath = path.join(FIXTURES_DIR, inputSvg);
  const outputPath = path.join(TEMP_DIR, inputSvg.replace('.svg', '.png'));

  const { stdout, stderr } = await execFilePromise(
    'node',
    [SVG2PNG_PATH, inputPath, '--output', outputPath, ...args],
    {
      timeout: INKSCAPE_EXEC_TIMEOUT // Use the configured Inkscape timeout
    }
  );

  return { stdout, stderr, outputPath };
}

describe('sbb-inkscape-svg2png Integration Tests', () => {
  let inkscapeAvailable = false;

  beforeAll(async () => {
    // WHY: no setup when the Inkscape gate is off — every test that needs it is skipped.
    if (!INKSCAPE_RUNNING) return;

    inkscapeAvailable = await checkInkscapeAvailable();

    // Create temp directory for test outputs
    if (!fs.existsSync(TEMP_DIR)) {
      fs.mkdirSync(TEMP_DIR, { recursive: true });
    }
  });

  afterAll(() => {
    // Clean up temp directory
    if (fs.existsSync(TEMP_DIR)) {
      fs.rmSync(TEMP_DIR, { recursive: true, force: true });
    }
  });

  describe.skipIf(!INKSCAPE_RUNNING)('Basic PNG Export', () => {
    it('should convert SVG to PNG', async () => {
      if (!inkscapeAvailable) {
        console.warn('⚠️  Skipping test: Inkscape not installed');
        return;
      }

      const { outputPath } = await runSvg2Png('simple-rect.svg');

      // Check output file exists
      expect(fs.existsSync(outputPath)).toBe(true);

      // Check it's a PNG file (PNG signature: 89 50 4E 47)
      const fileBuffer = fs.readFileSync(outputPath);
      expect(fileBuffer[0]).toBe(0x89);
      expect(fileBuffer[1]).toBe(0x50);
      expect(fileBuffer[2]).toBe(0x4e);
      expect(fileBuffer[3]).toBe(0x47);

      // Check file size is reasonable (not empty)
      const stats = fs.statSync(outputPath);
      expect(stats.size).toBeGreaterThan(100); // At least 100 bytes
    });

    it('should export circle SVG to PNG', async () => {
      if (!inkscapeAvailable) {
        console.warn('⚠️  Skipping test: Inkscape not installed');
        return;
      }

      const { outputPath } = await runSvg2Png('simple-circle.svg');

      expect(fs.existsSync(outputPath)).toBe(true);

      const fileBuffer = fs.readFileSync(outputPath);
      expect(fileBuffer[0]).toBe(0x89); // PNG signature
      expect(fileBuffer[1]).toBe(0x50);
    });
  });

  describe.skipIf(!INKSCAPE_RUNNING)('With Dimensions', () => {
    it('should export with specific width and height', async () => {
      if (!inkscapeAvailable) {
        console.warn('⚠️  Skipping test: Inkscape not installed');
        return;
      }

      const { outputPath } = await runSvg2Png('simple-rect.svg', [
        '--width',
        '256',
        '--height',
        '256'
      ]);

      expect(fs.existsSync(outputPath)).toBe(true);

      // Verify it's a valid PNG
      const fileBuffer = fs.readFileSync(outputPath);
      expect(fileBuffer[0]).toBe(0x89);
    });
  });

  describe.skipIf(!INKSCAPE_RUNNING)('With DPI', () => {
    it('should export with custom DPI', async () => {
      if (!inkscapeAvailable) {
        console.warn('⚠️  Skipping test: Inkscape not installed');
        return;
      }

      const { outputPath } = await runSvg2Png('simple-rect.svg', ['--dpi', '150']);

      expect(fs.existsSync(outputPath)).toBe(true);

      const fileBuffer = fs.readFileSync(outputPath);
      expect(fileBuffer[0]).toBe(0x89); // PNG signature
    });
  });

  describe.skipIf(!INKSCAPE_RUNNING)('Export Area Options', () => {
    it('should export with area-page option', async () => {
      if (!inkscapeAvailable) {
        console.warn('⚠️  Skipping test: Inkscape not installed');
        return;
      }

      const { outputPath } = await runSvg2Png('simple-rect.svg', ['--area-page']);

      expect(fs.existsSync(outputPath)).toBe(true);
    });

    it('should export with area-drawing option', async () => {
      if (!inkscapeAvailable) {
        console.warn('⚠️  Skipping test: Inkscape not installed');
        return;
      }

      const { outputPath } = await runSvg2Png('simple-rect.svg', ['--area-drawing']);

      expect(fs.existsSync(outputPath)).toBe(true);
    });
  });

  describe.skipIf(!INKSCAPE_RUNNING)('Compression and Quality', () => {
    it('should export with compression level', async () => {
      if (!inkscapeAvailable) {
        console.warn('⚠️  Skipping test: Inkscape not installed');
        return;
      }

      const { outputPath } = await runSvg2Png('simple-rect.svg', ['--compression', '9']);

      expect(fs.existsSync(outputPath)).toBe(true);
    });

    it('should export with antialiasing level', async () => {
      if (!inkscapeAvailable) {
        console.warn('⚠️  Skipping test: Inkscape not installed');
        return;
      }

      const { outputPath } = await runSvg2Png('simple-rect.svg', ['--antialias', '3']);

      expect(fs.existsSync(outputPath)).toBe(true);
    });
  });

  describe.skipIf(!INKSCAPE_RUNNING)('Background Options', () => {
    it('should export with background color', async () => {
      if (!inkscapeAvailable) {
        console.warn('⚠️  Skipping test: Inkscape not installed');
        return;
      }

      const { outputPath } = await runSvg2Png('simple-rect.svg', ['--background', 'white']);

      expect(fs.existsSync(outputPath)).toBe(true);

      const fileBuffer = fs.readFileSync(outputPath);
      expect(fileBuffer[0]).toBe(0x89);
    });

    it('should export with background and opacity', async () => {
      if (!inkscapeAvailable) {
        console.warn('⚠️  Skipping test: Inkscape not installed');
        return;
      }

      const { outputPath } = await runSvg2Png('simple-rect.svg', [
        '--background',
        '#ff0000',
        '--background-opacity',
        '0.5'
      ]);

      expect(fs.existsSync(outputPath)).toBe(true);
    });
  });

  describe('Help and Version', () => {
    it('should display help text', async () => {
      const { stdout } = await execFilePromise('node', [SVG2PNG_PATH, '--help']);

      expect(stdout).toContain('sbb-inkscape-svg2png');
      expect(stdout).toContain('Export SVG files to PNG');
      expect(stdout).toContain('--width');
      expect(stdout).toContain('--dpi');
    });

    it('should display version', async () => {
      const { stdout } = await execFilePromise('node', [SVG2PNG_PATH, '--version']);

      expect(stdout).toContain('sbb-inkscape-svg2png');
      expect(stdout).toContain('svg-bbox toolkit');
    });
  });
});
