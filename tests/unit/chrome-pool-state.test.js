/**
 * Browser-free state tests for lib/chrome-pool.cjs: getPoolStats on a fresh pool,
 * forceKillAll and shutdown on an empty pool, startGuardian/stopGuardian, and the
 * uncaughtException handler the module installs at require time.
 *
 * WHY in-process (unlike chrome-pool-cdp-host.test.js, which spawns a child):
 * these functions only touch pool state and timers, so the test requires the
 * module once in beforeAll under fake timers, then in afterAll removes exactly the
 * process listeners the require added and stops the guardian, so nothing leaks
 * into other test files in the same worker.
 *
 * Never calls acquireBrowser, createBrowser or getLaunchOptions: those launch or
 * download Chromium. The pool and wait queue therefore stay empty, so the
 * forceKillAll and shutdown tests cover only their empty-pool paths.
 *
 * Library observation (not a test failure): shutdown() never clears the timer of
 * its Promise.race timeout, so after a successful shutdown that timer stays
 * pending for timeoutMs (30000 ms by default, 5000 ms from the exit handler).
 */

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const POOL = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../lib/chrome-pool.cjs'
);

// Events whose listeners the module registers at require time.
const PROCESS_EVENTS = ['uncaughtException', 'SIGINT', 'SIGTERM', 'beforeExit'];

// Env values set before the require, so the CONFIG parsing is exercised with
// known inputs; every other SVG_BBOX_* pool variable is unset for the require.
const POOL_ENV = {
  SVG_BBOX_MAX_BROWSERS: '4',
  SVG_BBOX_GUARDIAN_INTERVAL: '60000',
  SVG_BBOX_MAX_QUEUE_SIZE: '7'
};
const UNSET_ENV = [
  'SVG_BBOX_BROWSER_IDLE_TIMEOUT',
  'SVG_BBOX_BROWSER_CLOSE_TIMEOUT',
  'SVG_BBOX_BROWSER_MAX_USE_TIME',
  'SVG_BBOX_POOL_VERBOSE'
];

/** @type {any} */
let pool;
/** @type {Record<string, Function[]>} */
const addedListeners = {};
/** @type {Record<string, number>} */
const countBefore = {};
/** @type {Record<string, string|undefined>} */
const savedEnv = {};
/** Fake timers pending right after the require (the require-time guardian). */
let timersAfterRequire = -1;

beforeAll(() => {
  for (const key of [...Object.keys(POOL_ENV), ...UNSET_ENV]) {
    savedEnv[key] = process.env[key];
  }
  Object.assign(process.env, POOL_ENV);
  for (const key of UNSET_ENV) {
    delete process.env[key];
  }

  // A fresh module instance even if another file in this worker loaded it.
  delete require.cache[POOL];

  /** @type {Record<string, Function[]>} */
  const before = {};
  for (const event of PROCESS_EVENTS) {
    before[event] = process.listeners(/** @type {any} */ (event));
    countBefore[event] = process.listenerCount(event);
  }

  // Fake timers before the require, so the require-time guardian interval is a
  // fake timer that vi.getTimerCount() can see and that never fires.
  vi.useFakeTimers();
  pool = require(POOL);
  timersAfterRequire = vi.getTimerCount();

  for (const event of PROCESS_EVENTS) {
    addedListeners[event] = process
      .listeners(/** @type {any} */ (event))
      .filter((fn) => !before[event].includes(fn));
  }
});

afterAll(() => {
  pool.stopGuardian();
  vi.clearAllTimers();
  vi.useRealTimers();
  for (const event of PROCESS_EVENTS) {
    for (const fn of addedListeners[event] || []) {
      process.removeListener(event, /** @type {any} */ (fn));
    }
  }
  delete require.cache[POOL];
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});

afterEach(() => {
  pool.stopGuardian();
  vi.restoreAllMocks();
});

describe('chrome-pool require-time side effects', () => {
  it('adds exactly one listener for uncaughtException, SIGINT, SIGTERM and beforeExit', () => {
    const added = {};
    const counts = {};
    const expectedCounts = {};
    for (const event of PROCESS_EVENTS) {
      added[event] = addedListeners[event].length;
      counts[event] = process.listenerCount(event);
      expectedCounts[event] = countBefore[event] + 1;
    }
    expect(added).toEqual({ uncaughtException: 1, SIGINT: 1, SIGTERM: 1, beforeExit: 1 });
    expect(counts).toEqual(expectedCounts);
  });

  it('starts the guardian interval at require time', () => {
    expect(timersAfterRequire).toBe(1);
  });

  it('uncaughtException listener logs the error and empties the pool', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const err = new Error('boom from test');

    addedListeners.uncaughtException[0](err);

    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy).toHaveBeenCalledWith(
      '[chrome-pool] Uncaught exception, forcing cleanup:',
      err
    );
    const stats = pool.getPoolStats();
    expect(stats.total).toBe(0);
    expect(stats.queued).toBe(0);
  });
});

describe('getPoolStats on a fresh pool', () => {
  it('reports an empty pool with every counter at zero', () => {
    const stats = pool.getPoolStats();

    expect(Object.keys(stats).sort()).toEqual(['acquired', 'config', 'idle', 'queued', 'total']);
    expect(stats.total).toBe(0);
    expect(stats.acquired).toBe(0);
    expect(stats.idle).toBe(0);
    expect(stats.queued).toBe(0);
  });

  it('config reflects the env values parsed at require time and the defaults', () => {
    const { config } = pool.getPoolStats();

    expect(config).toEqual({
      MAX_CONCURRENT_BROWSERS: 4,
      BROWSER_IDLE_TIMEOUT_MS: 30000,
      BROWSER_CLOSE_TIMEOUT_MS: 10000,
      BROWSER_MAX_USE_TIME_MS: 300000,
      GUARDIAN_INTERVAL_MS: 60000,
      MAX_QUEUE_SIZE: 7,
      VERBOSE: false
    });
    expect(config).toEqual(pool.CONFIG);
  });

  it('returns a fresh config copy on each call and the exported CONFIG is frozen', () => {
    const first = pool.getPoolStats();
    first.config.MAX_CONCURRENT_BROWSERS = 99;

    const second = pool.getPoolStats();
    expect(second.config).not.toBe(first.config);
    expect(second.config.MAX_CONCURRENT_BROWSERS).toBe(4);
    expect(Object.isFrozen(pool.CONFIG)).toBe(true);
    expect(pool.CONFIG.MAX_CONCURRENT_BROWSERS).toBe(4);
  });
});

describe('startGuardian / stopGuardian', () => {
  it('stopGuardian clears the running interval and a second stop is a no-op', () => {
    pool.startGuardian();
    expect(vi.getTimerCount()).toBe(1);

    pool.stopGuardian();
    expect(vi.getTimerCount()).toBe(0);

    pool.stopGuardian();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('startGuardian schedules one interval at GUARDIAN_INTERVAL_MS and does not stack', () => {
    pool.stopGuardian();
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');

    pool.startGuardian();
    pool.startGuardian();

    expect(vi.getTimerCount()).toBe(1);
    expect(setIntervalSpy).toHaveBeenCalledTimes(1);
    expect(setIntervalSpy).toHaveBeenCalledWith(expect.any(Function), 60000);
  });

  it('a guardian tick on an empty pool keeps the interval and the pool empty', () => {
    pool.startGuardian();

    vi.advanceTimersByTime(60000 * 2);

    expect(vi.getTimerCount()).toBe(1);
    expect(pool.getPoolStats().total).toBe(0);
  });
});

describe('forceKillAll on an empty pool', () => {
  it('returns without throwing and leaves the pool empty and the guardian running', () => {
    pool.startGuardian();

    expect(pool.forceKillAll()).toBeUndefined();

    const stats = pool.getPoolStats();
    expect(stats.total).toBe(0);
    expect(stats.queued).toBe(0);
    expect(vi.getTimerCount()).toBe(1);
  });
});

// Must stay last: shutdown() sets a private isShuttingDown latch that is never reset.
describe('shutdown on an empty pool', () => {
  it('stops the guardian, emits shutdown once, and a second call is a no-op', async () => {
    pool.startGuardian();
    expect(vi.getTimerCount()).toBe(1);
    const onShutdown = vi.fn();
    pool.poolEvents.on('shutdown', onShutdown);

    try {
      await pool.shutdown(50);

      expect(onShutdown).toHaveBeenCalledTimes(1);
      // The guardian interval is gone; the one pending timer is the uncleared
      // Promise.race timeout of shutdown (see the file header).
      expect(vi.getTimerCount()).toBe(1);
      vi.advanceTimersByTime(50);
      expect(vi.getTimerCount()).toBe(0);

      await pool.shutdown(50);
      expect(onShutdown).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);

      const stats = pool.getPoolStats();
      expect(stats.total).toBe(0);
      expect(stats.queued).toBe(0);
    } finally {
      pool.poolEvents.removeListener('shutdown', onShutdown);
    }
  });
});
