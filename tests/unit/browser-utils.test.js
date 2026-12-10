/**
 * browser-utils.cjs preview opening routes through the one finder
 * (lib/ensure-browser.cjs findBrowser) — TRDD-60I023AM.
 *
 * WHY stubs: these tests must never open a real browser window. The finder
 * and spawn are injected through openInChrome's options argument.
 */

import { describe, it, expect } from 'vitest';
import { EventEmitter } from 'events';
import { createRequire } from 'module';
import { execFileSync } from 'child_process';

const require = createRequire(import.meta.url);
const { openInChrome, detectChrome } = require('../../browser-utils.cjs');

const FILE = '/tmp/preview.html';

/**
 * Stub spawn that records its calls and reports a successful start.
 * @param {{fail?: boolean, exitCode?: number}} [opts]
 */
function makeSpawn(opts = {}) {
  /** @type {Array<{command: string, args: string[], options: any}>} */
  const calls = [];
  /**
   * @param {string} command
   * @param {string[]} args
   * @param {any} options
   */
  const spawn = (command, args, options) => {
    calls.push({ command, args, options });
    const child = Object.assign(new EventEmitter(), { unref: () => {} });
    process.nextTick(() => {
      if (opts.fail) child.emit('error', new Error('spawn ENOENT (stub)'));
      else {
        child.emit('spawn');
        // macOS `open` is awaited until it exits; report its exit code.
        child.emit('exit', opts.exitCode ?? 0);
      }
    });
    return child;
  };
  return { spawn, calls };
}

const BRAVE_MAC = {
  path: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  source: 'system',
  id: 'brave',
  label: 'Brave'
};

describe('openInChrome uses the detected browser', () => {
  it('macOS: opens the .app bundle of the detected browser with open -a', async () => {
    const { spawn, calls } = makeSpawn();
    const result = await openInChrome(FILE, {
      env: {},
      platform: 'darwin',
      findBrowser: () => BRAVE_MAC,
      spawn
    });
    expect(result).toEqual({ success: true, error: null });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.command).toBe('open');
    expect(calls[0]?.args).toEqual(['-a', '/Applications/Brave Browser.app', FILE]);
  });

  it('macOS: runs a detected executable outside any .app bundle directly', async () => {
    const { spawn, calls } = makeSpawn();
    const result = await openInChrome(FILE, {
      env: {},
      platform: 'darwin',
      findBrowser: () => ({
        path: '/opt/chromium/chrome',
        source: 'user-specified',
        id: 'custom',
        label: 'Custom browser'
      }),
      spawn
    });
    expect(result.success).toBe(true);
    expect(calls[0]?.command).toBe('/opt/chromium/chrome');
    expect(calls[0]?.args).toEqual([FILE]);
  });

  it('Linux: runs the detected executable with the file, detached', async () => {
    const { spawn, calls } = makeSpawn();
    const result = await openInChrome(FILE, {
      env: {},
      platform: 'linux',
      findBrowser: () => ({
        path: '/usr/bin/brave-browser',
        source: 'system',
        id: 'brave',
        label: 'Brave'
      }),
      spawn
    });
    expect(result.success).toBe(true);
    expect(calls[0]?.command).toBe('/usr/bin/brave-browser');
    expect(calls[0]?.args).toEqual([FILE]);
    expect(calls[0]?.options).toMatchObject({ detached: true, stdio: 'ignore' });
  });

  it('Windows: runs the detected executable directly (no cmd /c start)', async () => {
    const { spawn, calls } = makeSpawn();
    const exe = 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe';
    const result = await openInChrome('C:\\tmp\\preview.html', {
      env: {},
      platform: 'win32',
      findBrowser: () => ({ path: exe, source: 'system', id: 'brave', label: 'Brave' }),
      spawn
    });
    expect(result.success).toBe(true);
    expect(calls[0]?.command).toBe(exe);
    expect(calls[0]?.args).toEqual(['C:\\tmp\\preview.html']);
  });

  it('returns an error and spawns nothing when no browser is found', async () => {
    const { spawn, calls } = makeSpawn();
    const result = await openInChrome(FILE, {
      env: {},
      platform: 'darwin',
      findBrowser: () => null,
      spawn
    });
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/not found/i);
    expect(calls).toHaveLength(0);
  });

  it('returns an error (does not throw) when the finder throws', async () => {
    const { spawn, calls } = makeSpawn();
    const result = await openInChrome(FILE, {
      env: {},
      platform: 'darwin',
      findBrowser: () => {
        throw new Error('Unknown SVG_BBOX_BROWSER "nope"');
      },
      spawn
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain('Unknown SVG_BBOX_BROWSER');
    expect(calls).toHaveLength(0);
  });

  it('returns an error when the browser process fails to start', async () => {
    const { spawn } = makeSpawn({ fail: true });
    const result = await openInChrome(FILE, {
      env: {},
      platform: 'darwin',
      findBrowser: () => BRAVE_MAC,
      spawn
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain('Brave');
    expect(result.error).toContain('ENOENT');
  });

  it('still rejects an invalid file path before looking for a browser', async () => {
    const { spawn, calls } = makeSpawn();
    const result = await openInChrome('bad\npath', {
      env: {},
      platform: 'darwin',
      findBrowser: () => BRAVE_MAC,
      spawn
    });
    expect(result.success).toBe(false);
    expect(calls).toHaveLength(0);
  });
  it('macOS: returns an error when open exits non-zero', async () => {
    const { spawn } = makeSpawn({ exitCode: 1 });
    const result = await openInChrome(FILE, {
      env: {},
      platform: 'darwin',
      findBrowser: () => BRAVE_MAC,
      spawn
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain('exited with code 1');
  });

  it('opens nothing when SVG_BBOX_NO_OPEN=1 (set by the test harness)', async () => {
    const { spawn, calls } = makeSpawn();
    const result = await openInChrome(FILE, {
      env: { SVG_BBOX_NO_OPEN: '1' },
      platform: 'darwin',
      findBrowser: () => BRAVE_MAC,
      spawn
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain('SVG_BBOX_NO_OPEN');
    expect(calls).toHaveLength(0);
  });
});

describe('the vitest harness blocks real browser windows', () => {
  // WHY: CLIs run by tests (sbb-compare without --headless, --auto-open)
  // must never open a desktop window; tests/helpers/global-setup.js sets
  // SVG_BBOX_NO_OPEN=1 and it must reach workers and their child processes.
  it('SVG_BBOX_NO_OPEN=1 is set in the test worker', () => {
    expect(process.env.SVG_BBOX_NO_OPEN).toBe('1');
  });

  it('SVG_BBOX_NO_OPEN=1 reaches a child process spawned by a test', () => {
    const out = execFileSync(process.execPath, [
      '-e',
      'process.stdout.write(process.env.SVG_BBOX_NO_OPEN || "unset")'
    ]).toString();
    expect(out).toBe('1');
  });

  it('openInChrome with the real environment spawns nothing', async () => {
    const { spawn, calls } = makeSpawn();
    const result = await openInChrome(FILE, { findBrowser: () => BRAVE_MAC, spawn });
    expect(result.success).toBe(false);
    expect(calls).toHaveLength(0);
  });
});

describe('detectChrome reports the finder result', () => {
  it('returns the detected path and label', async () => {
    expect(await detectChrome({ findBrowser: () => BRAVE_MAC })).toEqual({
      found: true,
      path: BRAVE_MAC.path,
      name: 'Brave'
    });
  });

  it('returns found: false when the finder finds nothing', async () => {
    expect(await detectChrome({ findBrowser: () => null })).toEqual({
      found: false,
      path: null,
      name: null
    });
  });
});
