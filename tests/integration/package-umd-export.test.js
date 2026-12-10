/**
 * Integration test: the 'svg-bbox/umd' subpath export (issue #6).
 *
 * WHY: require.resolve('svg-bbox') follows the exports map's "require"
 * condition to SvgVisualBBox.cjs, a Node shim that throws
 * "require is not defined" when injected into a Puppeteer page. The README
 * and the shim's error message told users to inject that path. The fix adds
 * "./umd": "./SvgVisualBBox.js" to exports; this test proves it from a real
 * install of the packed tarball.
 *
 * Resolution runs in a child node process whose cwd is the temp install, so
 * the package's self-reference from this repo cannot satisfy it.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TMP_BASE = process.platform === 'win32' ? os.tmpdir() : '/tmp';
// WHY 5 min: npm install fetches the runtime dependencies from the registry.
const SETUP_TIMEOUT_MS = 300000;

/**
 * Run npm with the given args; throw with its output on failure.
 * @param {string[]} args
 * @param {string} cwd
 * @returns {string} stdout
 */
function npm(args, cwd) {
  const result = spawnSync('npm', args, {
    cwd,
    encoding: 'utf8',
    shell: process.platform === 'win32', // npm is npm.cmd on Windows
    env: { ...process.env, PUPPETEER_SKIP_DOWNLOAD: '1' }
  });
  if (result.status !== 0) {
    throw new Error(
      `npm ${args.join(' ')} failed (exit ${result.status}): ${result.stderr || result.stdout}`
    );
  }
  return result.stdout;
}

/**
 * Resolve a module specifier from inside the temp install.
 * @param {string} specifier
 * @param {string} cwd
 * @returns {string}
 */
function resolveFrom(specifier, cwd) {
  const result = spawnSync(
    process.execPath,
    ['-e', `process.stdout.write(require.resolve(${JSON.stringify(specifier)}))`],
    { cwd, encoding: 'utf8' }
  );
  if (result.status !== 0) {
    throw new Error(`require.resolve(${specifier}) failed: ${result.stderr}`);
  }
  return result.stdout.trim();
}

describe('svg-bbox/umd subpath export (packed tarball)', () => {
  /** @type {string} */
  let tempDir = '';

  beforeAll(() => {
    tempDir = fs.realpathSync(fs.mkdtempSync(path.join(TMP_BASE, 'svg-bbox-umd-export-')));
    const packJson = npm(
      ['pack', '--ignore-scripts', '--json', '--pack-destination', tempDir],
      ROOT
    );
    const tarball = path.join(tempDir, JSON.parse(packJson)[0].filename);
    fs.writeFileSync(
      path.join(tempDir, 'package.json'),
      JSON.stringify({ name: 'umd-export-check', version: '0.0.0', private: true })
    );
    npm(['install', '--ignore-scripts', '--no-audit', '--no-fund', tarball], tempDir);
  }, SETUP_TIMEOUT_MS);

  afterAll(() => {
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("require.resolve('svg-bbox/umd') returns the installed browser UMD bundle", () => {
    const resolved = resolveFrom('svg-bbox/umd', tempDir);
    const installDir = path.join(tempDir, 'node_modules', 'svg-bbox') + path.sep;
    expect(resolved.startsWith(installDir)).toBe(true);
    expect(path.basename(resolved)).toBe('SvgVisualBBox.js');
  });

  it("require.resolve('svg-bbox') still returns the Node shim", () => {
    expect(path.basename(resolveFrom('svg-bbox', tempDir))).toBe('SvgVisualBBox.cjs');
  });
});
