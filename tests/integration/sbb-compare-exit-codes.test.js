/**
 * sbb-compare exit codes (TRDD-D4UTV1G9): 0 identical, 1 differ, 2 any error.
 *
 * WHY: errors used to exit 1, the same code as "images differ", because
 * runCLI() exits with getExitCode() and ignored the 2 that main() had set.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(ROOT, 'sbb-compare.cjs');
const svg = (/** @type {string} */ fill) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100"><rect x="10" y="10" width="80" height="80" fill="${fill}"/></svg>`;

describe('sbb-compare exit codes', () => {
  let dir = '';

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(ROOT, 'tests', '.tmp-compare-exit-'));
    fs.writeFileSync(path.join(dir, 'a.svg'), svg('blue'));
    fs.writeFileSync(path.join(dir, 'same.svg'), svg('blue'));
    fs.writeFileSync(path.join(dir, 'other.svg'), svg('red'));
    fs.writeFileSync(path.join(dir, 'pipe.txt'), 'a.svg|same.svg\n');
    // WHY an FBF fixture: with plain SVGs a bad --fbf-frame already failed with
    // "neither input is an FBF", which hid that "7,23" was read as frame 7.
    fs.copyFileSync(
      path.join(ROOT, 'tests', 'fixtures', 'fbf-three-frames.fbf.svg'),
      path.join(dir, 'anim.fbf.svg')
    );
    fs.writeFileSync(path.join(dir, 'mixed.txt'), 'a.svg\tsame.svg\na.svg\tnope.svg\n');
    fs.writeFileSync(path.join(dir, 'differ.txt'), 'a.svg\tother.svg\n');
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** @param {string[]} args */
  // WHY the fixed flags come first: a flag that lacks its value must be last.
  const run = (args) =>
    spawnSync(process.execPath, [CLI, '--headless', '--no-html', ...args], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 120000
    });

  it.each([
    ['a missing input file', ['a.svg', 'nope.svg']],
    ['an unknown flag', ['a.svg', 'same.svg', '--no-such-flag']],
    ['a bad --fbf-frame', ['a.svg', 'same.svg', '--fbf-frame', 'abc']],
    ['a missing --batch file', ['--batch', 'nope.txt']]
  ])('exits 2 on %s', (_name, args) => {
    const result = run(args);
    expect({ status: result.status, stderr: result.stderr }).toMatchObject({ status: 2 });
  });

  it('exits 2 on a --batch line without a tab and says why', () => {
    const result = run(['--batch', 'pipe.txt']);
    expect(result.stderr).toContain('Invalid batch file format');
    expect(result.status).toBe(2);
  });

  it('exits 2 and names the flag when its value is missing', () => {
    const result = run(['a.svg', 'same.svg', '--out-diff']);
    expect(result.stderr).toContain('Missing value for flag: --out-diff');
    expect(result.status).toBe(2);
  });

  // TRDD-PWF4BUK9: the next flag used to be taken as the value (--headless became
  // the diff path and failed with 'Invalid file extension'), losing that flag.
  it('exits 2 and names the flag when the next token is another flag', () => {
    const result = run(['a.svg', 'same.svg', '--out-diff', '--headless']);
    expect(result.stderr).toContain('Missing value for flag: --out-diff');
    expect(result.status).toBe(2);
  });

  it('exits 0 for identical images', () => {
    const result = run(['a.svg', 'same.svg']);
    expect({ status: result.status, stderr: result.stderr }).toMatchObject({ status: 0 });
  });

  it('exits 1 for differing images', () => {
    const result = run(['a.svg', 'other.svg']);
    expect({ status: result.status, stderr: result.stderr }).toMatchObject({ status: 1 });
  });

  // WHY (TRDD-HYW6HHP5): the --fbf-frame flags were parsed with parseFloat, so
  // "7,23" pinned frame 7, "1-30" frame 1 and "2abc" frame 2 without a word.
  // Only sbb-svg2png takes lists and ranges; here every bad value is an error
  // that names the flag and the value.
  describe.each(['--fbf-frame', '--fbf-frame-a', '--fbf-frame-b'])('%s', (flag) => {
    it.each(['7,23', '1-30', '2abc', '1.5', '0'])('exits 2 on %s and names it', (value) => {
      const result = run(['anim.fbf.svg', 'anim.fbf.svg', flag, value]);
      expect(result.stderr).toContain(`${flag} `);
      expect(result.stderr).toContain(`"${value}"`);
      expect(result.status).toBe(2);
    });
  });

  // WHY (TRDD-HYW6HHP5): --batch used to exit 0 even when pairs failed, so a
  // script could only find the failures by reading the JSON.
  it('--batch processes every pair and exits 2 when one pair fails', () => {
    const result = run(['--batch', 'mixed.txt', '--json']);
    const summary = JSON.parse(result.stdout);
    expect(summary.results.length).toBe(2);
    expect(summary.results[0].diffPercentage).toBe(0);
    expect(summary.results[1].failed).toBe(true);
    expect(summary.failed).toBe(1);
    expect(result.status).toBe(2);
  });

  it('--batch exits 0 when the pairs only differ', () => {
    const result = run(['--batch', 'differ.txt', '--json']);
    const summary = JSON.parse(result.stdout);
    expect(summary.results.length).toBe(1);
    expect(summary.results[0].diffPercentage).toBeGreaterThan(0);
    expect(summary.failed).toBe(0);
    expect(result.status).toBe(0);
  });
});
