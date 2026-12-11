/**
 * Integration Tests for sbb-inkscape-extract.cjs
 *
 * Tests the Inkscape-based SVG object extraction tool.
 * These tests require Inkscape to be installed on the system.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { CLI_TIMEOUT_MS } from '../../config/timeouts.js';
import { canRunInkscapeTests } from '../helpers/inkscape-running.js';

const execFilePromise = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// CLI_EXEC_TIMEOUT: Timeout for CLI tool execution in integration tests
// WHY * 4 (was * 2): release-pipeline parallel load — see sibling test files.
const CLI_EXEC_TIMEOUT = CLI_TIMEOUT_MS * 4;

const EXTRACT_PATH = path.join(__dirname, '../../sbb-inkscape-extract.cjs');
// WHY under tests/: the CLI only accepts paths inside the current working directory.
const TEMP_DIR = path.join(__dirname, '../.tmp-inkscape-extract-tests');

// WHY gate on a RUNNING Inkscape, not an installed one: with 10 000+ fonts a
// cold Inkscape start takes minutes, so tests that launch it run only when
// Inkscape is already running (owner order, 2026-12-10). See
// tests/helpers/inkscape-running.js — the gate never launches Inkscape.
const INKSCAPE_RUNNING = canRunInkscapeTests();

// Helper to run sbb-inkscape-extract
async function runExtract(inputSvg, objectId, args = []) {
  const inputPath = path.join(TEMP_DIR, inputSvg);
  const outputPath = path.join(TEMP_DIR, `extracted_${objectId}.svg`);

  const { stdout, stderr } = await execFilePromise(
    'node',
    [EXTRACT_PATH, inputPath, '--id', objectId, '--output', outputPath, ...args],
    {
      // Use the CLI-wide timeout (120 s) instead of a hardcoded 30 s. The
      // tool now applies up-to-5 s startup jitter under VITEST/CI to
      // stagger parallel inkscape launches (see lib/inkscape-utils.cjs),
      // and Inkscape itself can take 60+ s for the first cold launch on
      // font-heavy systems — 30 s wasn't enough headroom.
      timeout: CLI_EXEC_TIMEOUT
    }
  );

  return { stdout, stderr, outputPath };
}

describe('sbb-inkscape-extract Integration Tests', () => {
  beforeAll(() => {
    // WHY: no setup when the Inkscape gate is off — every test that needs it is
    // skipped.
    if (!INKSCAPE_RUNNING) return;

    // Create temp directory for test outputs
    if (!fs.existsSync(TEMP_DIR)) {
      fs.mkdirSync(TEMP_DIR, { recursive: true });
    }

    // Create a test SVG with multiple objects
    const testSvg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">
  <rect id="rect1" x="10" y="10" width="50" height="50" fill="blue"/>
  <circle id="circle1" cx="150" cy="150" r="30" fill="red"/>
  <text id="text1" x="50" y="100" font-size="20">Hello</text>
</svg>`;
    // WHY the temp dir (TRDD-7I9XZWA9): tests never write under tests/fixtures,
    // where multi-objects.svg is a tracked file.
    fs.writeFileSync(path.join(TEMP_DIR, 'multi-objects.svg'), testSvg);
  });

  afterAll(() => {
    // Removes the generated input and all outputs
    if (fs.existsSync(TEMP_DIR)) {
      fs.rmSync(TEMP_DIR, { recursive: true, force: true });
    }
  });

  describe.skipIf(!INKSCAPE_RUNNING)('Basic Object Extraction', () => {
    it('should extract a single object by ID', async () => {
      const { outputPath } = await runExtract('multi-objects.svg', 'rect1');

      // Check output file exists
      expect(fs.existsSync(outputPath)).toBe(true);

      // Verify output is valid SVG
      const outputContent = fs.readFileSync(outputPath, 'utf-8');
      expect(outputContent).toContain('<svg');
      expect(outputContent).toContain('</svg>');
      expect(outputContent).toContain('rect1'); // Should contain the extracted object
    });

    it('should extract circle object', async () => {
      const { outputPath } = await runExtract('multi-objects.svg', 'circle1');

      expect(fs.existsSync(outputPath)).toBe(true);

      const outputContent = fs.readFileSync(outputPath, 'utf-8');
      expect(outputContent).toContain('<svg');
      expect(outputContent).toContain('circle1');
    });
  });

  describe.skipIf(!INKSCAPE_RUNNING)('With Margin Parameter', () => {
    it('should extract object with margin', async () => {
      const { outputPath } = await runExtract('multi-objects.svg', 'rect1', ['--margin', '10']);

      expect(fs.existsSync(outputPath)).toBe(true);

      // Output should be valid SVG
      const outputContent = fs.readFileSync(outputPath, 'utf-8');
      expect(outputContent).toContain('<svg');
      expect(outputContent).toContain('rect1');
    });
  });

  describe.skipIf(!INKSCAPE_RUNNING)('Error Handling', () => {
    it('should fail gracefully for non-existent object ID', async () => {
      await expect(runExtract('multi-objects.svg', 'nonexistent-id')).rejects.toThrow();
    });
  });

  describe.skipIf(!INKSCAPE_RUNNING)('Batch Mode', () => {
    it('should process batch file with multiple extractions', async () => {
      // Create batch file with relative paths from PROJECT ROOT
      // WHY: Security validation only allows files within cwd
      // So we run from project root and use relative paths to the temp dir
      const batchFile = path.join(TEMP_DIR, 'batch-extract.txt');
      const relativeInputSvg = 'tests/.tmp-inkscape-extract-tests/multi-objects.svg';
      const relativeOutputDir = 'tests/.tmp-inkscape-extract-tests';
      const batchContent = `# Batch extraction test
${relativeInputSvg}\trect1\t${relativeOutputDir}/batch_rect1.svg
${relativeInputSvg}\tcircle1\t${relativeOutputDir}/batch_circle1.svg
${relativeInputSvg}\ttext1\t${relativeOutputDir}/batch_text1.svg`;

      fs.writeFileSync(batchFile, batchContent);

      // Run batch extraction from PROJECT ROOT (not TEMP_DIR)
      // WHY: Security validation restricts paths to cwd - the temp dir is inside the project root
      const projectRoot = path.join(__dirname, '../..');
      const { stdout } = await execFilePromise('node', [EXTRACT_PATH, '--batch', batchFile], {
        timeout: CLI_EXEC_TIMEOUT,
        cwd: projectRoot
      });

      // Check outputs exist
      expect(fs.existsSync(path.join(TEMP_DIR, 'batch_rect1.svg'))).toBe(true);
      expect(fs.existsSync(path.join(TEMP_DIR, 'batch_circle1.svg'))).toBe(true);
      expect(fs.existsSync(path.join(TEMP_DIR, 'batch_text1.svg'))).toBe(true);

      // Verify stdout shows progress
      expect(stdout).toContain('[1/3]');
      expect(stdout).toContain('[2/3]');
      expect(stdout).toContain('[3/3]');
      expect(stdout).toContain('Batch complete');
    });

    it('should handle batch file with comments and empty lines', async () => {
      // Create batch file with comments and relative paths from PROJECT ROOT
      // WHY: Security validation only allows files within cwd
      const batchFile = path.join(TEMP_DIR, 'batch-comments.txt');
      const relativeInputSvg = 'tests/.tmp-inkscape-extract-tests/multi-objects.svg';
      const relativeOutputDir = 'tests/.tmp-inkscape-extract-tests';
      const batchContent = `# This is a comment

# Extract rect
${relativeInputSvg}\trect1\t${relativeOutputDir}/batch_comment_rect.svg

# Another comment
`;

      fs.writeFileSync(batchFile, batchContent);

      // Run batch extraction from PROJECT ROOT (not TEMP_DIR)
      // WHY: Security validation restricts paths to cwd
      const projectRoot = path.join(__dirname, '../..');
      await execFilePromise('node', [EXTRACT_PATH, '--batch', batchFile], {
        timeout: CLI_EXEC_TIMEOUT,
        cwd: projectRoot
      });

      // Check output exists
      expect(fs.existsSync(path.join(TEMP_DIR, 'batch_comment_rect.svg'))).toBe(true);
    });

    it('should fail for empty batch file', async () => {
      const batchFile = path.join(TEMP_DIR, 'batch-empty.txt');
      fs.writeFileSync(batchFile, '# Only comments\n\n');

      await expect(
        execFilePromise('node', [EXTRACT_PATH, '--batch', batchFile], {
          timeout: 30000
        })
      ).rejects.toThrow();
    });

    it('should fail for invalid batch file format', async () => {
      const batchFile = path.join(TEMP_DIR, 'batch-invalid.txt');
      fs.writeFileSync(batchFile, 'only-one-field.svg\n');

      await expect(
        execFilePromise('node', [EXTRACT_PATH, '--batch', batchFile], {
          timeout: 30000
        })
      ).rejects.toThrow();
    });

    it('should apply margin to all batch extractions', async () => {
      // Create batch file with relative paths from PROJECT ROOT
      // WHY: Security validation only allows files within cwd
      const batchFile = path.join(TEMP_DIR, 'batch-margin.txt');
      const relativeInputSvg = 'tests/.tmp-inkscape-extract-tests/multi-objects.svg';
      const relativeOutputDir = 'tests/.tmp-inkscape-extract-tests';
      const batchContent = `${relativeInputSvg}\trect1\t${relativeOutputDir}/batch_margin_rect.svg
${relativeInputSvg}\tcircle1\t${relativeOutputDir}/batch_margin_circle.svg`;

      fs.writeFileSync(batchFile, batchContent);

      // Run batch extraction with margin from PROJECT ROOT (not TEMP_DIR)
      // WHY: Security validation restricts paths to cwd
      const projectRoot = path.join(__dirname, '../..');
      await execFilePromise('node', [EXTRACT_PATH, '--batch', batchFile, '--margin', '5'], {
        timeout: CLI_EXEC_TIMEOUT,
        cwd: projectRoot
      });

      // Check outputs exist
      expect(fs.existsSync(path.join(TEMP_DIR, 'batch_margin_rect.svg'))).toBe(true);
      expect(fs.existsSync(path.join(TEMP_DIR, 'batch_margin_circle.svg'))).toBe(true);
    });
  });

  describe('Help and Version', () => {
    it('should display help text', async () => {
      const { stdout } = await execFilePromise('node', [EXTRACT_PATH, '--help']);

      expect(stdout).toContain('sbb-inkscape-extract');
      expect(stdout).toContain('Extract a single object');
      expect(stdout).toContain('--id');
      expect(stdout).toContain('--batch');
    });

    it('should display version', async () => {
      const { stdout } = await execFilePromise('node', [EXTRACT_PATH, '--version']);

      expect(stdout).toContain('sbb-inkscape-extract');
      expect(stdout).toContain('svg-bbox toolkit');
    });
  });
});
