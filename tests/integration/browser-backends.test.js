/**
 * Backend runs against a real browser (TRDD-UD8U4WOC): paired results, every
 * browser CLI over the native CDP adapter, attach leaving existing tabs alone,
 * and no temp profile left behind.
 *
 * WHY the wrapper script as SVG_BBOX_BROWSER_PATH: it records the arguments of
 * every browser launch, so a test can prove WHICH backend ran (each one uses its
 * own profile dir prefix). Equal numbers alone would also pass if both runs
 * silently used the same backend.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const puppeteer = require('puppeteer');
const { PNG } = require('pngjs');
const { findBrowser } = require('../../lib/ensure-browser.cjs');
const { reapBrowserGroupOnExit } = require('../../lib/puppeteer-utils.cjs');

const run = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TOLERANCE_PX = 4;
const found = findBrowser();

describe.skipIf(!found || process.platform === 'win32')('browser backends', () => {
  let work = '';
  let tmp = '';
  let launchLog = '';
  let wrapper = '';

  beforeAll(() => {
    work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sbbt-')));
    tmp = path.join(work, 't');
    fs.mkdirSync(tmp);
    launchLog = path.join(work, 'launches.log');
    wrapper = path.join(work, 'browser.sh');
    fs.writeFileSync(
      wrapper,
      `#!/bin/sh\nprintf '%s\\n' "$@" >> "${launchLog}"\nexec "${found?.path}" "$@"\n`,
      { mode: 0o755 }
    );
    fs.copyFileSync(path.join(ROOT, 'tests/fixtures/simple-rect.svg'), path.join(work, 'a.svg'));
    fs.writeFileSync(
      path.join(work, 'id.svg'),
      fs.readFileSync(path.join(work, 'a.svg'), 'utf8').replace('<rect ', '<rect id="r" ')
    );
  });

  afterAll(() => {
    fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  });

  /**
   * Runs a CLI without the shared test browser, unless the caller passes one.
   * @param {string} tool
   * @param {string[]} args
   */
  async function cli(tool, args) {
    const env = { ...process.env };
    delete env.SBB_BROWSER_WS;
    delete env.SVG_BBOX_BACKEND;
    delete env.SVG_BBOX_BROWSER;
    delete env.PUPPETEER_EXECUTABLE_PATH;
    Object.assign(env, {
      SVG_BBOX_BROWSER_PATH: wrapper,
      SVG_BBOX_SKIP_BROWSER_DOWNLOAD: '1',
      SVG_BBOX_NO_OPEN: '1',
      TMPDIR: tmp
    });
    return run('node', [path.join(ROOT, `${tool}.cjs`), ...args], {
      cwd: work,
      env,
      timeout: 120000
    });
  }

  const readLaunches = () => (fs.existsSync(launchLog) ? fs.readFileSync(launchLog, 'utf8') : '');
  const leftovers = () => fs.readdirSync(tmp).filter((n) => /^(sbb-cdp-|sbb-launcher-)/.test(n));

  /** All x/y/width/height numbers of a sbb-getbbox JSON result, in order. */
  function numbers(/** @type {any} */ value, /** @type {number[]} */ out = []) {
    if (value && typeof value === 'object') {
      for (const [key, v] of Object.entries(value)) {
        if (['x', 'y', 'width', 'height'].includes(key) && typeof v === 'number') out.push(v);
        else numbers(v, out);
      }
    }
    return out;
  }

  /** @param {string} name @param {string[]} flags */
  async function measure(name, flags) {
    fs.rmSync(launchLog, { force: true });
    await cli('sbb-getbbox', ['a.svg', '--json', `${name}.json`, ...flags]);
    const bbox = numbers(JSON.parse(fs.readFileSync(path.join(work, `${name}.json`), 'utf8')));
    await cli('sbb-svg2png', ['a.svg', `${name}.png`, ...flags]);
    const png = PNG.sync.read(fs.readFileSync(path.join(work, `${name}.png`)));
    return { bbox, size: [png.width, png.height], launches: readLaunches() };
  }

  /** @typedef {{bbox: number[], size: number[]}} Measured */
  /** @type {Measured | undefined} the default-backend result */
  let baseline;

  /** @param {Measured} actual @param {Measured | undefined} expected */
  function expectClose(actual, expected) {
    const want = [...(expected?.bbox ?? []), ...(expected?.size ?? [])];
    const got = [...actual.bbox, ...actual.size];
    expect(got).toHaveLength(want.length);
    got.forEach((n, i) => {
      expect(Math.abs(n - Number(want[i]))).toBeLessThanOrEqual(TOLERANCE_PX);
    });
  }

  it('gives the same results within 4 px on puppeteer, cdp and launcher', async () => {
    const base = await measure('puppeteer', []);
    baseline = base;
    expect(base.bbox.length).toBeGreaterThanOrEqual(4);
    expect(base.launches).toContain('puppeteer_dev_chrome_profile');

    for (const [name, marker] of [
      ['cdp', 'sbb-cdp-'],
      ['launcher', 'sbb-launcher-']
    ]) {
      const other = await measure(String(name), ['--backend', String(name)]);
      expect(other.launches).toContain(marker);
      expect(other.launches).not.toContain('puppeteer_dev_chrome_profile');
      expectClose(other, base);
      expect(leftovers()).toEqual([]);
    }
  }, 300000);

  it.each([
    ['sbb-chrome-getbbox', ['id.svg', 'r']],
    ['sbb-chrome-extract', ['id.svg', '--id', 'r', '--output', 'o.svg', '--png', 'o.png']],
    ['sbb-extract', ['id.svg', '--list']],
    ['sbb-fix-viewbox', ['id.svg', 'fixed.svg']],
    ['sbb-compare', ['a.svg', 'id.svg']],
    ['sbb-test', ['id.svg']]
  ])(
    '%s runs over the native CDP backend',
    async (tool, args) => {
      fs.rmSync(launchLog, { force: true });
      await cli(tool, [...args, '--backend=cdp']);
      expect(readLaunches()).toContain('sbb-cdp-');
      expect(readLaunches()).not.toContain('puppeteer_dev_chrome_profile');
      expect(leftovers()).toEqual([]);
    },
    180000
  );

  it('attach backends leave the existing tabs and the browser alone', async () => {
    const expected = baseline ?? (await measure('puppeteer', []));
    const owner = await puppeteer.launch({
      headless: true,
      executablePath: found?.path,
      args: ['--no-sandbox']
    });
    reapBrowserGroupOnExit(owner.process()); // TRDD-NMBE4SZ7
    try {
      const marker = await owner.newPage();
      await marker.setContent('<title>pre-existing</title>');
      const wsEndpoint = owner.wsEndpoint();
      const httpUrl = `http://127.0.0.1:${new URL(wsEndpoint).port}`;
      const tabs = async () => {
        const list = await (await globalThis.fetch(`${httpUrl}/json/list`)).json();
        return list
          .filter((/** @type {any} */ t) => t.type === 'page')
          .map((/** @type {any} */ t) => `${t.id} ${t.url}`)
          .sort();
      };
      const before = await tabs();
      fs.rmSync(launchLog, { force: true });
      for (const backend of ['puppeteer-attach', 'cdp-attach']) {
        for (const url of [httpUrl, wsEndpoint]) {
          const flags = ['--backend', backend, '--cdp-url', url];
          const result = await measure(`${backend}-attached`, flags);
          expectClose(result, expected);
          expect(result.launches).toBe('');
        }
        // sbb-compare shuts down without passing its pages
        await cli('sbb-compare', ['a.svg', 'id.svg', '--backend', backend, '--cdp-url', httpUrl]);
        expect(readLaunches()).toBe('');
        expect(await tabs()).toEqual(before);
        expect(owner.connected).toBe(true);
        await expect(marker.title()).resolves.toBe('pre-existing');
      }
      expect(readLaunches()).toBe('');
    } finally {
      await owner.close();
    }
  }, 300000);

  it('refuses a non-loopback --cdp-url without --cdp-allow-remote', async () => {
    for (const backend of ['cdp-attach', 'puppeteer-attach']) {
      await expect(
        cli('sbb-getbbox', ['a.svg', '--backend', backend, '--cdp-url', 'http://192.0.2.1:9222'])
      ).rejects.toThrow(/--cdp-allow-remote/);
    }
  }, 60000);

  it('rejects a typed --cdp-url with a backend that launches its own browser', async () => {
    for (const extra of [[], ['--backend', 'cdp'], ['--backend', 'auto']]) {
      await expect(
        cli('sbb-getbbox', ['a.svg', '--cdp-url', 'http://127.0.0.1:9222', ...extra])
      ).rejects.toThrow(/--cdp-url needs an attach backend.*puppeteer-attach.*cdp-attach/);
    }
  }, 60000);

  it('rejects an unknown backend id', async () => {
    await expect(cli('sbb-svg2png', ['a.svg', 'x.png', '--backend', 'selenium'])).rejects.toThrow(
      /Unknown backend "selenium"/
    );
  }, 60000);
});
