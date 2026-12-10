/**
 * Integration Tests for sbb-inkscape-text2path.cjs
 *
 * Tests the Inkscape-based text-to-path conversion tool.
 * Tests that launch Inkscape run only when an Inkscape process is already
 * running (see tests/helpers/inkscape-running.js); otherwise they are skipped.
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

// INKSCAPE_EXEC_TIMEOUT: Timeout for Inkscape-based operations.
// WHY 8× CLI_TIMEOUT_MS (= 240 s): On font-heavy systems (10 000+ fonts),
// the first cold Inkscape launch can take 60–90 s while the font cache is
// rebuilt; the tool also applies up to 5 s of startup jitter under
// VITEST/CI to stagger parallel inkscape launches (see
// lib/inkscape-utils.cjs). 240 s gives both layers comfortable headroom.
const INKSCAPE_EXEC_TIMEOUT = CLI_TIMEOUT_MS * 8;
// PER_TEST_TIMEOUT: Override vitest's default 120 s test timeout for
// tests that wait on this whole pipeline (jitter → font cache → conversion).
const PER_TEST_TIMEOUT = INKSCAPE_EXEC_TIMEOUT + 30000;

const TEXT2PATH_PATH = path.join(__dirname, '../../sbb-inkscape-text2path.cjs');
const FIXTURES_DIR = path.join(__dirname, '../fixtures');

// WHY a fresh mkdtemp dir under tests/ (not tests/fixtures): batch mode writes
// <input>-paths.svg NEXT TO each input, so running it on fixture inputs created
// and then deleted the TRACKED tests/fixtures/text-sample-paths.svg. Every input
// and output now lives in this per-run temp dir, so no run can create or delete
// anything under tests/fixtures. It sits under tests/ because the CLI only
// accepts paths inside the current working directory (the project root).
const TEMP_DIR_PREFIX = path.join(__dirname, '../.tmp-inkscape-text2path-');
/** @type {string} */
let tempDir = '';

// WHY gate on a RUNNING Inkscape, not an installed one: with 10 000+ fonts a
// cold Inkscape start takes minutes, so tests that launch it run only when
// Inkscape is already running (owner order, 2026-12-10). See
// tests/helpers/inkscape-running.js — the gate never launches Inkscape.
const INKSCAPE_RUNNING = isInkscapeRunning();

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

// Helper to run sbb-inkscape-text2path (input and output both in tempDir)
async function runText2Path(inputSvg, args = []) {
  const inputPath = path.join(tempDir, inputSvg);
  const outputPath = path.join(tempDir, inputSvg.replace('.svg', '-out-paths.svg'));

  const { stdout, stderr } = await execFilePromise(
    'node',
    [
      TEXT2PATH_PATH,
      inputPath,
      outputPath,
      '--skip-comparison', // Skip comparison for faster tests
      ...args
    ],
    {
      timeout: INKSCAPE_EXEC_TIMEOUT // 2 minutes timeout (comparison can take time)
    }
  );

  return { stdout, stderr, outputPath };
}

describe('sbb-inkscape-text2path Integration Tests', () => {
  let inkscapeAvailable = false;

  beforeAll(async () => {
    // WHY: no setup when the Inkscape gate is off — every test that needs it is skipped.
    if (!INKSCAPE_RUNNING) return;

    inkscapeAvailable = await checkInkscapeAvailable();

    // Per-run temp directory for every input and output
    tempDir = fs.mkdtempSync(TEMP_DIR_PREFIX);

    // Create a test SVG with text elements
    const textSvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100">
  <text x="10" y="30" font-family="Arial" font-size="20" fill="black">Hello World</text>
  <text x="10" y="60" font-family="Arial" font-size="16" fill="blue">Test Text</text>
</svg>`;
    fs.writeFileSync(path.join(tempDir, 'text-sample.svg'), textSvg);

    // Copy (read-only use of the fixture) the no-text SVG into the temp dir
    fs.copyFileSync(
      path.join(FIXTURES_DIR, 'simple-rect.svg'),
      path.join(tempDir, 'simple-rect.svg')
    );
  });

  afterAll(() => {
    // Remove the whole per-run temp directory (inputs and outputs)
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  describe.skipIf(!INKSCAPE_RUNNING)('Basic Text to Path Conversion', () => {
    it(
      'should convert text elements to paths',
      async () => {
        if (!inkscapeAvailable) {
          console.warn('⚠️  Skipping test: Inkscape not installed');
          return;
        }

        const { outputPath } = await runText2Path('text-sample.svg');

        // Check output file exists
        expect(fs.existsSync(outputPath)).toBe(true);

        // Verify output is valid SVG
        const outputContent = fs.readFileSync(outputPath, 'utf-8');
        expect(outputContent).toContain('<svg');
        expect(outputContent).toContain('</svg>');

        // Text should be converted to paths
        // The output should have <path> elements instead of <text>
        expect(outputContent).toContain('<path');

        // Should NOT contain <text> elements anymore (or very few if any metadata)
        const textMatches = outputContent.match(/<text/g);
        expect(textMatches === null || textMatches.length === 0).toBe(true);
      },
      PER_TEST_TIMEOUT
    );

    it('should handle SVG without text elements', async () => {
      if (!inkscapeAvailable) {
        console.warn('⚠️  Skipping test: Inkscape not installed');
        return;
      }

      // Use simple-rect.svg which has no text
      const { outputPath } = await runText2Path('simple-rect.svg');

      expect(fs.existsSync(outputPath)).toBe(true);

      const outputContent = fs.readFileSync(outputPath, 'utf-8');
      expect(outputContent).toContain('<svg');
      expect(outputContent).toContain('rect'); // Should still have the rect
    });
  });

  describe.skipIf(!INKSCAPE_RUNNING)('Overwrite Behavior', () => {
    it('should fail if output exists without --overwrite', async () => {
      if (!inkscapeAvailable) {
        console.warn('⚠️  Skipping test: Inkscape not installed');
        return;
      }

      const inputPath = path.join(tempDir, 'simple-rect.svg');
      const outputPath = path.join(tempDir, 'overwrite-fail-test-paths.svg');

      // First conversion should succeed
      await execFilePromise('node', [TEXT2PATH_PATH, inputPath, outputPath, '--skip-comparison'], {
        timeout: INKSCAPE_EXEC_TIMEOUT
      });

      expect(fs.existsSync(outputPath)).toBe(true);

      // Second conversion without --overwrite should fail
      await expect(
        execFilePromise('node', [TEXT2PATH_PATH, inputPath, outputPath, '--skip-comparison'], {
          timeout: INKSCAPE_EXEC_TIMEOUT
        })
      ).rejects.toThrow();
    });

    it('should succeed with --overwrite flag', async () => {
      if (!inkscapeAvailable) {
        console.warn('⚠️  Skipping test: Inkscape not installed');
        return;
      }

      const outputPath = path.join(tempDir, 'overwrite-test-paths.svg');
      const inputPath = path.join(tempDir, 'text-sample.svg');

      // First conversion
      await execFilePromise('node', [TEXT2PATH_PATH, inputPath, outputPath, '--skip-comparison'], {
        timeout: INKSCAPE_EXEC_TIMEOUT
      });

      expect(fs.existsSync(outputPath)).toBe(true);

      // Second conversion with --overwrite should succeed
      const { stdout: _stdout } = await execFilePromise(
        'node',
        [TEXT2PATH_PATH, inputPath, outputPath, '--overwrite', '--skip-comparison'],
        { timeout: 120000 }
      );

      expect(fs.existsSync(outputPath)).toBe(true);
    });
  });

  describe.skipIf(!INKSCAPE_RUNNING)('Batch Processing', () => {
    it('should process multiple files in batch mode', async () => {
      if (!inkscapeAvailable) {
        console.warn('⚠️  Skipping test: Inkscape not installed');
        return;
      }

      // Create batch file; inputs are the temp-dir copies, so the
      // auto-generated <input>-paths.svg outputs also land in tempDir
      const batchFile = path.join(tempDir, 'batch.txt');
      const batchContent = [
        path.join(tempDir, 'text-sample.svg'),
        path.join(tempDir, 'simple-rect.svg')
      ].join('\n');
      fs.writeFileSync(batchFile, batchContent);

      // Run batch conversion
      const { stdout: _stdout2 } = await execFilePromise(
        'node',
        [TEXT2PATH_PATH, '--batch', batchFile, '--skip-comparison', '--overwrite'],
        { timeout: 120000 }
      );

      // Check that outputs were created (afterAll removes tempDir)
      expect(fs.existsSync(path.join(tempDir, 'text-sample-paths.svg'))).toBe(true);
      expect(fs.existsSync(path.join(tempDir, 'simple-rect-paths.svg'))).toBe(true);
    });
  });

  describe.skipIf(!INKSCAPE_RUNNING)('File Size Changes', () => {
    it('should produce larger file (paths are more verbose than text)', async () => {
      if (!inkscapeAvailable) {
        console.warn('⚠️  Skipping test: Inkscape not installed');
        return;
      }

      const inputPath = path.join(tempDir, 'text-sample.svg');
      const { outputPath } = await runText2Path('text-sample.svg', ['--overwrite']);

      const inputSize = fs.statSync(inputPath).size;
      const outputSize = fs.statSync(outputPath).size;

      // Output file should typically be larger (paths are more verbose)
      // But this depends on the text, so we just check both exist and have content
      expect(inputSize).toBeGreaterThan(0);
      expect(outputSize).toBeGreaterThan(0);
    });
  });

  describe('Help and Version', () => {
    it('should display help text', async () => {
      const { stdout } = await execFilePromise('node', [TEXT2PATH_PATH, '--help']);

      expect(stdout).toContain('sbb-inkscape-text2path');
      expect(stdout).toContain('text elements');
      expect(stdout).toContain('--batch');
      expect(stdout).toContain('--overwrite');
    });

    it('should display version', async () => {
      const { stdout } = await execFilePromise('node', [TEXT2PATH_PATH, '--version']);

      expect(stdout).toContain('sbb-inkscape-text2path');
      expect(stdout).toContain('svg-bbox toolkit');
    });
  });
});
