/**
 * playwright.config.js picks its browser through the one finder
 * (lib/ensure-browser.cjs) — TRDD-60I023AM.
 *
 * WHY injected detect options: the decision is tested for machines with and
 * without Google Chrome, independent of what this host has installed.
 */

import { describe, it, expect } from 'vitest';
import config, { chromiumProjectUse } from '../../playwright.config.js';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const BRAVE = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';

/**
 * Detect options for a fake macOS host with the given executables installed.
 * @param {string[]} installed
 * @param {Record<string, string>} [env]
 */
function mac(installed, env = {}) {
  const set = new Set(installed);
  return {
    platform: 'darwin',
    home: '/nonexistent-home',
    env,
    bundled: () => null,
    resolveExecutable: (/** @type {string} */ p) => (set.has(p) ? p : null)
  };
}

describe('playwright.config.js browser choice', () => {
  it('uses channel chrome when Google Chrome is installed', () => {
    expect(chromiumProjectUse(mac([CHROME, BRAVE]))).toEqual({
      browserName: 'chromium',
      channel: 'chrome'
    });
  });

  it('uses the detected executable path when Google Chrome is not installed', () => {
    expect(chromiumProjectUse(mac([BRAVE]))).toEqual({
      browserName: 'chromium',
      launchOptions: { executablePath: BRAVE }
    });
  });

  it('honors SVG_BBOX_BROWSER over an installed Google Chrome', () => {
    expect(chromiumProjectUse(mac([CHROME, BRAVE], { SVG_BBOX_BROWSER: 'brave' }))).toEqual({
      browserName: 'chromium',
      launchOptions: { executablePath: BRAVE }
    });
  });

  it("falls back to Playwright's own Chromium when no browser is found", () => {
    expect(chromiumProjectUse(mac([]))).toEqual({ browserName: 'chromium' });
  });

  it('the exported config carries the computed browser choice', () => {
    const use = config.projects?.[0]?.use;
    expect(use).toEqual(chromiumProjectUse());
  });
});
