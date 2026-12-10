/**
 * Unit tests for applyStartupJitter() in lib/inkscape-utils.cjs (issue #11).
 *
 * WHY: an invalid SBB_INKSCAPE_JITTER_MS value (e.g. "off") used to take an
 * empty branch that skipped the interactive early return, so an interactive
 * CLI run paid a random 0-5 s delay. The documented default is: no jitter
 * outside VITEST/CI, 5000 ms max under VITEST/CI. An invalid value must warn
 * once on stderr and then apply that default.
 *
 * These tests never launch Inkscape: inkscape-utils.cjs has no imports and
 * applyStartupJitter() only sleeps. Fake timers keep them instant.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const MODULE_PATH = require.resolve('../../lib/inkscape-utils.cjs');

/** Load a fresh module instance so its warn-once flag starts clean. */
function loadFresh() {
  delete require.cache[MODULE_PATH];
  return require(MODULE_PATH);
}

const ENV_KEYS = ['SBB_INKSCAPE_JITTER_MS', 'VITEST', 'CI'];
/** @type {Record<string, string | undefined>} */
let savedEnv = {};

describe('applyStartupJitter with an invalid SBB_INKSCAPE_JITTER_MS', () => {
  beforeEach(() => {
    savedEnv = {};
    for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('interactive run: warns once on stderr and applies no jitter', async () => {
    delete process.env.VITEST;
    delete process.env.CI;
    process.env.SBB_INKSCAPE_JITTER_MS = 'off';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { applyStartupJitter } = loadFresh();

    const first = applyStartupJitter();
    expect(vi.getTimerCount()).toBe(0);
    await first;
    await applyStartupJitter();
    expect(vi.getTimerCount()).toBe(0);

    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('SBB_INKSCAPE_JITTER_MS');
  });

  it('test/CI run: warns and applies the default 5000 ms jitter bound', async () => {
    delete process.env.CI;
    process.env.VITEST = 'true';
    process.env.SBB_INKSCAPE_JITTER_MS = '-3';
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const timeoutSpy = vi.spyOn(globalThis, 'setTimeout');
    const { applyStartupJitter } = loadFresh();

    const pending = applyStartupJitter();
    expect(vi.getTimerCount()).toBe(1);
    // Math.random() is 0.5, so the default bound gives floor(0.5 * 5001) ms.
    expect(timeoutSpy.mock.calls[0]?.[1]).toBe(2500);
    await vi.runAllTimersAsync();
    await pending;

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('valid values are unchanged and silent', async () => {
    delete process.env.VITEST;
    delete process.env.CI;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { applyStartupJitter } = loadFresh();

    process.env.SBB_INKSCAPE_JITTER_MS = '0';
    await applyStartupJitter();
    expect(vi.getTimerCount()).toBe(0);

    process.env.SBB_INKSCAPE_JITTER_MS = '100';
    const pending = applyStartupJitter();
    expect(vi.getTimerCount()).toBe(1);
    await vi.runAllTimersAsync();
    await pending;

    expect(warn).not.toHaveBeenCalled();
  });
});
