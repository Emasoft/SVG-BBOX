/**
 * sbb-test.cjs falls back through the one browser finder
 * (lib/ensure-browser.cjs listBrowsers) instead of chrome-launcher, which
 * knows only Google Chrome — TRDD-60I023AM.
 *
 * WHY stubs: no browser is launched; connect/launch and the finder are
 * injected through launchBrowserWithFallback's deps argument.
 */

import { describe, it, expect, vi } from 'vitest';
import { EventEmitter } from 'events';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const { _internals } = require('../../sbb-test.cjs');
const { consumeBackendFlags } = require('../../lib/browser-backend.cjs');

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

  it('never falls back when a typed --cdp-url attach fails under SBB_BROWSER_WS', async () => {
    // WHY (TRDD-UD8U4WOC): with SBB_BROWSER_WS set the backend resolves as
    // "legacy", but launchOrConnect attaches to the typed --cdp-url; a local
    // launch would silently replace the browser the user asked for.
    vi.stubEnv('SVG_BBOX_BACKEND', '');
    vi.stubEnv('SBB_BROWSER_WS', 'ws://127.0.0.1:1/devtools/browser/x');
    consumeBackendFlags(['--cdp-url', 'http://127.0.0.1:1'], process.env);
    try {
      const { launch, launched } = makeLaunch();
      await expect(
        _internals.launchBrowserWithFallback([], {
          launchOrConnect: failingConnect,
          findBrowser: () => A,
          listBrowsers: () => [A, B],
          launch
        })
      ).rejects.toThrow(/--cdp-url/);
      expect(launched).toEqual([]);
    } finally {
      consumeBackendFlags([], process.env);
      vi.unstubAllEnvs();
    }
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

  it('reaps the process group of a browser it launched itself (TRDD-NMBE4SZ7)', async () => {
    // WHY: the default fallback launch bypasses launchSecureBrowser, so it must
    // attach the same group reap itself. The fake child never emits 'exit', so
    // nothing is signalled; the test only checks that the reap was attached.
    // WHY .default: puppeteer 25+ is ESM-only; its require() namespace is read-only,
    // so the fake goes on the PuppeteerNode instance that sbb-test.cjs calls.
    const puppeteer = require('puppeteer').default;
    const origLaunch = puppeteer.launch;
    const child = Object.assign(new EventEmitter(), {
      pid: 999999,
      exitCode: null,
      signalCode: null
    });
    const fakeBrowser = { process: () => child };
    /** @type {string[]} */
    const launched = [];
    puppeteer.launch = async (/** @type {{executablePath: string}} */ opts) => {
      launched.push(opts.executablePath);
      return fakeBrowser;
    };
    try {
      const browser = await _internals.launchBrowserWithFallback([], {
        launchOrConnect: failingConnect,
        findBrowser: () => A,
        listBrowsers: () => [A, B]
      });
      expect(browser).toBe(fakeBrowser);
      expect(launched).toEqual([B.path]);
      expect(child.listenerCount('exit')).toBe(process.platform === 'win32' ? 0 : 1);
    } finally {
      puppeteer.launch = origLaunch;
    }
  });
});
