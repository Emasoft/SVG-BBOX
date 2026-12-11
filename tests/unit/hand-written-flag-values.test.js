/**
 * The CLIs with their own argument loop must not take the next flag as the value
 * of a value flag (TRDD-KQNXEFDV, follow-up of TRDD-PWF4BUK9). Before the fix,
 * `--allow-paths --fbf-frame 2 x.svg` made "--fbf-frame" the allowed path and "2"
 * the input. Every case stops inside the argument parser: no browser and no
 * Inkscape is started, so each command line is chosen to fail before that.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let work = '';

beforeAll(() => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'sbb-flagval-'));
});

afterAll(() => {
  fs.rmSync(work, { recursive: true, force: true });
});

/**
 * Runs a CLI and resolves with its exit code and combined output; never rejects.
 * @param {string} tool
 * @param {string[]} args
 * @returns {Promise<{code: number, out: string}>}
 */
function run(tool, args) {
  const env = { ...process.env, SVG_BBOX_SKIP_BROWSER_DOWNLOAD: '1', SVG_BBOX_NO_OPEN: '1' };
  delete env.SBB_BROWSER_WS;
  delete env.SVG_BBOX_BACKEND;
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [path.join(ROOT, `${tool}.cjs`), ...args],
      { cwd: work, env, timeout: 60000 },
      (error, stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : -1) : 0;
        resolve({ code, out: `${stdout}${stderr}` });
      }
    );
  });
}

describe('a value flag followed by another flag is an error', () => {
  it.each([
    ['sbb-chrome-getbbox', ['--allow-paths', '--fbf-frame', '2', 'x.svg'], '--allow-paths'],
    ['sbb-chrome-getbbox', ['--json', '--fbf-frame', '2', 'x.svg'], '--json'],
    ['sbb-chrome-getbbox', ['x.svg', '--margin'], '--margin'],
    ['sbb-chrome-extract', ['--id', '--output', 'o.svg', 'x.svg'], '--id'],
    ['sbb-chrome-extract', ['--allow-paths', '--batch', 'list.txt'], '--allow-paths'],
    ['sbb-svg2png', ['--element-id', '--batch', 'list.txt'], '--element-id'],
    ['sbb-svg2png', ['--margin', '--batch', 'list.txt'], '--margin'],
    ['sbb-svg2png', ['--mode', '--batch', 'list.txt'], '--mode'],
    ['sbb-svg2png', ['--allow-paths', '--batch', 'list.txt'], '--allow-paths'],
    ['sbb-fix-viewbox', ['--batch', '--quiet'], '--batch'],
    ['sbb-inkscape-getbbox', ['--json', '--bogus'], '--json'],
    ['sbb-inkscape-extract', ['--batch', '--id', 'x'], '--batch'],
    ['sbb-inkscape-text2path', ['--batch', '--json', 'x.svg'], '--batch'],
    ['sbb-inkscape-svg2png', ['--batch', '--delete-png-after', 'x.svg'], '--batch']
  ])(
    '%s %j',
    async (tool, args, flag) => {
      const { code, out } = await run(tool, args);
      expect(code).not.toBe(0);
      expect(out).toContain(`Missing value for flag: ${flag}`);
    },
    70000
  );
});

describe('a negative number and a lone "-" are still values', () => {
  // Each line still fails, but later and for another reason than a missing value.
  it.each([
    ['sbb-chrome-getbbox', ['--margin', '-5', 'x.svg'], 'Margin must be a non-negative number'],
    ['sbb-chrome-getbbox', ['--json', '-', 'x.svg'], 'Input file not found: x.svg'],
    ['sbb-chrome-extract', ['--id', 'r', '--output', '-', 'x.svg'], 'Input file not found: x.svg'],
    ['sbb-svg2png', ['--margin', '-5', '--batch', 'list.txt', 'x.svg'], 'cannot be combined'],
    ['sbb-fix-viewbox', ['--fbf-frame', '-5', 'x.svg'], 'got: -5'],
    ['sbb-inkscape-getbbox', ['--json', '-', '--bogus'], 'Unknown option: --bogus'],
    ['sbb-inkscape-extract', ['--margin', '-5'], '--margin must be a non-negative number'],
    ['sbb-inkscape-text2path', ['--fbf-frame', '-5', 'x.svg'], 'positive integer'],
    ['sbb-inkscape-svg2png', ['--margin', '-5', 'x.svg'], '--margin must be a non-negative number']
  ])(
    '%s %j',
    async (tool, args, expected) => {
      const { code, out } = await run(tool, args);
      expect(code).not.toBe(0);
      expect(out).toContain(expected);
      expect(out).not.toContain('Missing value for flag');
    },
    70000
  );
});
