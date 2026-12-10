/**
 * sbb-test.cjs falls back through the one browser finder
 * (lib/ensure-browser.cjs listBrowsers) instead of chrome-launcher, which
 * knows only Google Chrome — TRDD-60I023AM.
 *
 * WHY stubs: no browser is launched; connect/launch and the finder are
 * injected through launchBrowserWithFallback's deps argument.
 */

import { describe, it, expect } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { _internals } = require('../../sbb-test.cjs');

const A = { path: '/browsers/a', source: 'system', id: 'chrome', label: 'Google Chrome' };
const B = { path: '/browsers/b', source: 'system', id: 'brave', label: 'Brave' };
const C = { path: '/browsers/c', source: 'system', id: 'edge', label: 'Microsoft Edge' };

/** @param {string[]} [failPaths] */
function makeLaunch(failPaths = []) {
  /** @type {string[]} */
  const launched = [];
  /** @param {{executablePath: string}} opts */
  const launch = async (opts) => {
    launched.push(opts.executablePath);
    if (failPaths.includes(opts.executablePath)) throw new Error('launch failed (stub)');
    return { stubBrowser: opts.executablePath };
  };
  return { launch, launched };
}

const failingConnect = async () => {
  throw new Error('first launch failed (stub)');
};

describe('sbb-test launchBrowserWithFallback', () => {
  it('returns the first launch when it succeeds and never falls back', async () => {
    const { launch, launched } = makeLaunch();
    /** @type {string[]} */
    const log = [];
    const browser = await _internals.launchBrowserWithFallback(log, {
      launchOrConnect: async () => ({ first: true }),
      findBrowser: () => A,
      listBrowsers: () => [A, B],
      launch
    });
    expect(browser).toEqual({ first: true });
    expect(launched).toEqual([]);
  });

  it('falls back to the next browser the finder lists, skipping the one already tried', async () => {
    const { launch, launched } = makeLaunch();
    /** @type {string[]} */
    const log = [];
    const browser = await _internals.launchBrowserWithFallback(log, {
      launchOrConnect: failingConnect,
      findBrowser: () => A,
      listBrowsers: () => [A, B, C],
      launch
    });
    expect(browser).toEqual({ stubBrowser: B.path });
    expect(launched).toEqual([B.path]);
    expect(log.join('\n')).toContain('Brave');
  });

  it('keeps trying listed browsers until one launches', async () => {
    const { launch, launched } = makeLaunch([B.path]);
    const browser = await _internals.launchBrowserWithFallback([], {
      launchOrConnect: failingConnect,
      findBrowser: () => A,
      listBrowsers: () => [A, B, C],
      launch
    });
    expect(browser).toEqual({ stubBrowser: C.path });
    expect(launched).toEqual([B.path, C.path]);
  });

  it('throws without launching when the finder lists no other browser', async () => {
    const { launch, launched } = makeLaunch();
    await expect(
      _internals.launchBrowserWithFallback([], {
        launchOrConnect: failingConnect,
        findBrowser: () => A,
        listBrowsers: () => [A],
        launch
      })
    ).rejects.toThrow(/browser/i);
    expect(launched).toEqual([]);
  });

  it('reports an invalid SVG_BBOX_BROWSER choice instead of trying other browsers', async () => {
    const { launch, launched } = makeLaunch();
    await expect(
      _internals.launchBrowserWithFallback([], {
        launchOrConnect: failingConnect,
        findBrowser: () => {
          throw new Error('Unknown SVG_BBOX_BROWSER "nope"');
        },
        listBrowsers: () => [A, B],
        launch
      })
    ).rejects.toThrow('Unknown SVG_BBOX_BROWSER');
    expect(launched).toEqual([]);
  });

  it('throws naming the user choice when the browser picked by SVG_BBOX_BROWSER fails to launch', async () => {
    const { launch, launched } = makeLaunch();
    const chosen = { ...B, source: 'user-selected' };
    await expect(
      _internals.launchBrowserWithFallback([], {
        launchOrConnect: failingConnect,
        findBrowser: () => chosen,
        listBrowsers: () => [chosen, A, C],
        launch
      })
    ).rejects.toThrow(/SVG_BBOX_BROWSER=brave[\s\S]*first launch failed \(stub\)/);
    expect(launched).toEqual([]);
  });

  it('throws naming the user choice when the SVG_BBOX_BROWSER_PATH browser fails to launch', async () => {
    const { launch, launched } = makeLaunch();
    const chosen = { ...B, source: 'user-specified', envVar: 'SVG_BBOX_BROWSER_PATH' };
    await expect(
      _internals.launchBrowserWithFallback([], {
        launchOrConnect: failingConnect,
        findBrowser: () => chosen,
        listBrowsers: () => [chosen, A, C],
        launch
      })
    ).rejects.toThrow(/SVG_BBOX_BROWSER_PATH=\/browsers\/b[\s\S]*first launch failed \(stub\)/);
    expect(launched).toEqual([]);
  });

  it('keeps the fallback for an auto-detected pick (CHROME_BIN is not a user choice)', async () => {
    const { launch, launched } = makeLaunch();
    const picked = { ...A, source: 'user-specified', envVar: 'CHROME_BIN' };
    const browser = await _internals.launchBrowserWithFallback([], {
      launchOrConnect: failingConnect,
      findBrowser: () => picked,
      listBrowsers: () => [picked, B],
      launch
    });
    expect(browser).toEqual({ stubBrowser: B.path });
    expect(launched).toEqual([B.path]);
  });
});
