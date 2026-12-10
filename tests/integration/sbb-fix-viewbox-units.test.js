/**
 * @file Regression tests for issue #10 (TRDD-F8FJ8X9A): sbb-fix-viewbox and non-pixel dimensions.
 * @description When only one of width/height was present, the missing one was derived with
 *   parseFloat(), so width="100%" was read as 100px and a fixed height="50" was written, which
 *   breaks the responsive aspect ratio. These tests assert that a percentage dimension leaves the
 *   missing one absent (with and without --force), and that a unit such as mm is kept in its unit.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { JSDOM } from 'jsdom';
import { CLI_TIMEOUT_MS } from '../../config/timeouts.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../..');

// Same budget as tests/integration/sbb-fix-viewbox.test.js (CLI subprocess + shared Chromium).
const CLI_EXEC_TIMEOUT = CLI_TIMEOUT_MS * 4;

/**
 * Run sbb-fix-viewbox on an SVG whose root carries the given size attributes and return the
 * width/height of the fixed root. The viewBox and the drawing are both 200x100 (aspect 2:1), so
 * the --force path regenerates the same viewBox and any derived value is deterministic.
 * @param {string} tempDir
 * @param {string} name
 * @param {string} sizeAttrs
 * @param {string[]} extraArgs
 */
async function fixAndRead(tempDir, name, sizeAttrs, extraArgs) {
  const inputPath = path.join(tempDir, `${name}.svg`);
  const outputPath = path.join(tempDir, `${name}_fixed.svg`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" ${sizeAttrs}>
  <rect x="0" y="0" width="200" height="100" fill="blue"/>
</svg>`;
  await fs.writeFile(inputPath, svg, 'utf8');

  await execFileAsync('node', ['sbb-fix-viewbox.cjs', inputPath, ...extraArgs], {
    cwd: projectRoot,
    timeout: CLI_EXEC_TIMEOUT
  });

  const content = await fs.readFile(outputPath, 'utf8');
  const dom = new JSDOM(content, { contentType: 'image/svg+xml' });
  const root = dom.window.document.querySelector('svg');
  return {
    width: root?.getAttribute('width') ?? null,
    height: root?.getAttribute('height') ?? null
  };
}

describe('sbb-fix-viewbox with percentage and unit dimensions (issue #10)', () => {
  /** @type {string} */
  let tempDir;

  beforeEach(async () => {
    const suffix = `${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    tempDir = path.join(projectRoot, `temp_sbb_fix_viewbox_units_test_${suffix}`);
    await fs.mkdir(tempDir, { recursive: true });
  });

  afterEach(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  for (const force of [false, true]) {
    const args = force ? ['--force'] : [];
    const label = force ? 'with --force' : 'without --force';

    it(`keeps width="100%" and leaves height absent (${label})`, async () => {
      const attrs = await fixAndRead(tempDir, 'w-percent', 'width="100%"', args);
      expect(attrs.width).toBe('100%');
      expect(attrs.height).toBeNull();
    });

    it(`keeps height="50%" and leaves width absent (${label})`, async () => {
      const attrs = await fixAndRead(tempDir, 'h-percent', 'height="50%"', args);
      expect(attrs.height).toBe('50%');
      expect(attrs.width).toBeNull();
    });
  }

  it('derives the missing height of width="10mm" in mm, not as pixels', async () => {
    const attrs = await fixAndRead(tempDir, 'w-mm', 'width="10mm"', []);
    expect(attrs.width).toBe('10mm');
    expect(attrs.height).toBe('5mm');
  });

  it('derives the missing width of height="10mm" in mm, not as pixels', async () => {
    const attrs = await fixAndRead(tempDir, 'h-mm', 'height="10mm"', []);
    expect(attrs.height).toBe('10mm');
    expect(attrs.width).toBe('20mm');
  });

  it('still derives a unitless missing height from a unitless width', async () => {
    const attrs = await fixAndRead(tempDir, 'w-px', 'width="400"', []);
    expect(attrs.width).toBe('400');
    expect(attrs.height).toBe('200');
  });

  it('falls back to the viewBox size for an unknown unit instead of copying it', async () => {
    const attrs = await fixAndRead(tempDir, 'w-foo', 'width="10foo"', []);
    expect(attrs.height).toBe('100');
  });
});
