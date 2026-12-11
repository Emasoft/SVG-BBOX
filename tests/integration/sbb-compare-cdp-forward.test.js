/**
 * sbb-compare hands a typed --cdp-url and --cdp-allow-remote down to the
 * sbb-fix-viewbox child that regenerateViewBox spawns (f9a94c4, TRDD-UD8U4WOC);
 * this test reaches that spawn (TRDD-HYW6HHP5).
 *
 * WHY a --require logger in NODE_OPTIONS: the child is started as plain node
 * inside sbb-compare, so its argv is visible only from inside that process. Every
 * node process of the run appends its argv to a log file, and the test reads the
 * sbb-fix-viewbox lines.
 * WHY SVGs with no viewBox, width or height: that makes the viewBox regeneration
 * mandatory, so the child is always spawned.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(ROOT, 'sbb-compare.cjs');
const SHARED_WS = process.env.SBB_BROWSER_WS;
const svg = (/** @type {string} */ fill) =>
  `<svg xmlns="http://www.w3.org/2000/svg"><rect x="10" y="10" width="80" height="80" fill="${fill}"/></svg>`;

describe.skipIf(!SHARED_WS)('sbb-compare forwards typed CDP flags to sbb-fix-viewbox', () => {
  let dir = '';
  let logger = '';

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(ROOT, 'tests', '.tmp-cdp-forward-'));
    fs.writeFileSync(path.join(dir, 'a.svg'), svg('blue'));
    fs.writeFileSync(path.join(dir, 'b.svg'), svg('red'));
    logger = path.join(dir, 'argv-logger.cjs');
    fs.writeFileSync(
      logger,
      "require('fs').appendFileSync(process.env.SBB_ARGV_LOG, JSON.stringify(process.argv) + '\\n');\n"
    );
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /**
   * Runs sbb-compare in dir and returns the argv of every sbb-fix-viewbox child.
   * @param {string} name log file name
   * @param {string[]} flags extra sbb-compare flags
   */
  function childArgvs(name, flags) {
    const log = path.join(dir, name);
    // WHY forward slashes: NODE_OPTIONS reads a backslash inside double quotes
    // as an escape, which would break a Windows path; node accepts '/' there.
    const required = logger.replace(/\\/g, '/');
    const result = spawnSync(
      process.execPath,
      [CLI, 'a.svg', 'b.svg', '--no-html', '--json', '--out-diff', `${name}.png`, ...flags],
      {
        cwd: dir,
        env: {
          ...process.env,
          SBB_ARGV_LOG: log,
          NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --require "${required}"`.trim()
        },
        encoding: 'utf8',
        timeout: 180000
      }
    );
    // 0 = identical, 1 = differ; 2 would mean the run failed before comparing.
    // On failure the assertion shows stderr instead of 'compared'.
    expect([0, 1].includes(result.status ?? -1) ? 'compared' : result.stderr).toBe('compared');
    const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n') : [];
    return lines
      .map((line) => /** @type {string[]} */ (JSON.parse(line)))
      .filter((argv) => String(argv[1]).endsWith('sbb-fix-viewbox.cjs'));
  }

  it('passes --cdp-url and --cdp-allow-remote to the child when they were typed', () => {
    const children = childArgvs('typed', [
      '--backend',
      'puppeteer-attach',
      '--cdp-url',
      String(SHARED_WS),
      '--cdp-allow-remote'
    ]);

    expect(children.length).toBeGreaterThan(0);
    for (const argv of children) {
      expect(argv).toContain('--force');
      expect(argv[argv.indexOf('--cdp-url') + 1]).toBe(SHARED_WS);
      expect(argv).toContain('--cdp-allow-remote');
    }
  }, 240000);

  it('passes neither flag when they were not typed', () => {
    const children = childArgvs('untyped', []);

    expect(children.length).toBeGreaterThan(0);
    for (const argv of children) {
      expect(argv).toContain('--force');
      expect(argv).not.toContain('--cdp-url');
      expect(argv).not.toContain('--cdp-allow-remote');
    }
  }, 240000);
});
