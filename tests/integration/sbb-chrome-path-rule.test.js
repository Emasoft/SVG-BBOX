/**
 * @file Input path rule and exit codes of sbb-chrome-getbbox and sbb-chrome-extract
 * (TRDD-I150R53Z): inputs are read only from the current directory unless
 * --allow-paths or --trusted-mode is given, and a failed measurement exits non-zero.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFile } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { CLI_TIMEOUT_MS } from '../../config/timeouts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REJECTED = 'File path outside allowed directories';
const SVG =
  '<svg viewBox="0 0 100 100" width="100" height="100" xmlns="http://www.w3.org/2000/svg">' +
  '<rect id="r" x="10" y="20" width="60" height="40" fill="blue"/></svg>';

let base = '';
let work = '';
let outside = '';

beforeAll(() => {
  base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sbb-rule-')));
  work = path.join(base, 'work');
  outside = path.join(base, 'outside');
  fs.mkdirSync(work);
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(work, 'in.svg'), SVG);
  fs.writeFileSync(path.join(outside, 'out.svg'), SVG);
  // Contains the text '<svg' but no svg element.
  fs.writeFileSync(path.join(work, 'nosvg.svg'), '<!-- <svg -->');
});

/**
 * Links to the outside file from the work dir. Called by the symlink cases only: where
 * creating a symlink is not permitted (Windows), those fail and the others still run.
 * @param {string} name
 */
function outsideLink(name) {
  // A retried case must not fail with EEXIST on the link its first attempt made.
  fs.rmSync(path.join(work, name), { force: true });
  fs.symlinkSync(path.join(outside, 'out.svg'), path.join(work, name));
  return name;
}

afterAll(() => {
  fs.rmSync(base, { recursive: true, force: true });
});

/**
 * Runs a CLI with the work dir as its current directory. Never rejects.
 * @param {string} tool
 * @param {string[]} args
 * @returns {Promise<{code: number | string, stdout: string, stderr: string}>}
 */
function cli(tool, args) {
  return new Promise((resolve) => {
    execFile(
      'node',
      [path.join(ROOT, tool + '.cjs'), ...args],
      { cwd: work, timeout: CLI_TIMEOUT_MS * 4 },
      (error, stdout, stderr) => {
        resolve({ code: error ? (error.code ?? 'killed') : 0, stdout, stderr });
      }
    );
  });
}

describe('sbb-chrome-getbbox input path rule', () => {
  it.each([
    ['an absolute path outside the current directory', () => path.join(outside, 'out.svg')],
    ['a relative path outside the current directory', () => '../outside/out.svg'],
    ['a symlink that points outside the current directory', () => outsideLink('link-getbbox.svg')]
  ])('rejects %s', async (_name, input) => {
    const r = await cli('sbb-chrome-getbbox', [input()]);
    expect(r.stderr).toContain(REJECTED);
    expect(r.code).toBe(10);
    expect(r.stdout).not.toContain('WHOLE CONTENT');
  });

  it.each([
    ['--allow-paths', () => ['--allow-paths', outside]],
    ['--allow-paths=', () => ['--allow-paths=' + work + ',' + outside]],
    ['--trusted-mode', () => ['--trusted-mode']]
  ])('reads an outside file with %s', async (_name, flags) => {
    const r = await cli('sbb-chrome-getbbox', [path.join(outside, 'out.svg'), ...flags()]);
    expect(r.stderr).not.toContain(REJECTED);
    expect(r.stdout).toMatch(/width:\s*60/);
    expect(r.code).toBe(0);
  });
});

describe('sbb-chrome-getbbox exit code', () => {
  it('is 0 when every requested element is measured', async () => {
    const r = await cli('sbb-chrome-getbbox', ['in.svg', 'r']);
    expect(r.code).toBe(0);
  });

  it('is 1 when one of the elements is not found, and still prints the others', async () => {
    const r = await cli('sbb-chrome-getbbox', ['in.svg', 'r', 'nope', '--quiet']);
    expect(r.stdout).toContain('r: 10.00,20.00,60.00,40.00');
    expect(r.stdout).toContain('nope: ERROR: Element not found');
    expect(r.code).toBe(1);
  });

  it('is 1 when the file has no SVG element, and still writes the JSON', async () => {
    const r = await cli('sbb-chrome-getbbox', ['nosvg.svg', '--json', 'nosvg.json']);
    const json = fs.readFileSync(path.join(work, 'nosvg.json'), 'utf8');
    expect(json).toContain('No SVG element found');
    expect(r.code).toBe(1);
  });
});

describe('sbb-chrome-extract input path rule', () => {
  /** @param {string} input @param {string} output @param {string[]} [flags] */
  const extract = (input, output, flags = []) =>
    cli('sbb-chrome-extract', [input, '--id', 'r', '--output', output, ...flags]);
  const written = (/** @type {string} */ name) => fs.existsSync(path.join(work, name));

  it.each([
    ['an absolute path outside the current directory', () => path.join(outside, 'out.svg')],
    ['a symlink that points outside the current directory', () => outsideLink('link-extract.svg')]
  ])('rejects %s', async (_name, input) => {
    const r = await extract(input(), 'rejected.svg');
    expect(r.stderr).toContain(REJECTED);
    expect(r.code).toBe(10);
    expect(written('rejected.svg')).toBe(false);
  });

  it.each([
    ['--allow-paths', 'allow.svg', () => ['--allow-paths', outside]],
    ['--trusted-mode', 'trusted.svg', () => ['--trusted-mode']]
  ])('reads an outside file with %s', async (_name, output, flags) => {
    const r = await extract(path.join(outside, 'out.svg'), output, flags());
    expect(r.stderr).not.toContain(REJECTED);
    expect(r.code).toBe(0);
    expect(written(output)).toBe(true);
  });

  it('rejects an outside input listed in a batch file, and reads it with --allow-paths', async () => {
    const line = path.join(outside, 'out.svg') + '\tr\tb.svg\n';
    fs.writeFileSync(path.join(work, 'list.txt'), line);

    const refused = await cli('sbb-chrome-extract', ['--batch', 'list.txt']);
    expect(refused.stderr).toContain(REJECTED);
    expect(refused.code).toBe(1);
    expect(written('b.svg')).toBe(false);

    const allowed = await cli('sbb-chrome-extract', [
      '--batch',
      'list.txt',
      '--allow-paths',
      outside
    ]);
    expect(allowed.code).toBe(0);
    expect(written('b.svg')).toBe(true);
  });

  it('rejects a batch file outside the current directory unless it is allowed', async () => {
    const list = path.join(outside, 'list.txt');
    fs.writeFileSync(list, 'in.svg\tr\tc.svg\n');

    const refused = await cli('sbb-chrome-extract', ['--batch', list]);
    expect(refused.stderr).toContain(REJECTED);
    expect(refused.code).toBe(10);
    expect(written('c.svg')).toBe(false);

    const allowed = await cli('sbb-chrome-extract', ['--batch', list, '--trusted-mode']);
    expect(allowed.code).toBe(0);
    expect(written('c.svg')).toBe(true);
  });
});

describe('sbb-chrome-extract --batch exit code', () => {
  // WHY the failing entry comes first (TRDD-N2FJ8VX7): the good one proves the batch goes on.
  it.each([
    ['normal', []],
    ['--quiet', ['--quiet']]
  ])('is 1 when an entry fails, after processing the others (%s)', async (name, flags) => {
    const good = 'good-' + name + '.svg';
    fs.writeFileSync(
      path.join(work, 'mixed.txt'),
      'in.svg\tnope\tbad.svg\nin.svg\tr\t' + good + '\n'
    );

    const r = await cli('sbb-chrome-extract', ['--batch', 'mixed.txt', ...flags]);

    expect(r.stderr).toContain('Failed: in.svg');
    expect(fs.existsSync(path.join(work, good))).toBe(true);
    expect(fs.existsSync(path.join(work, 'bad.svg'))).toBe(false);
    expect(r.code).toBe(1);
  });
});
