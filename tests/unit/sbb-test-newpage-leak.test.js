/**
 * Regression test for GitHub issue #5 (TRDD-BLQLP3CL): sbb-test.cjs called
 * browser.newPage() outside the try/finally that shuts the browser down, so a
 * failing newPage() left the launched browser running.
 *
 * WHY the stub is installed by patching lib/puppeteer-utils.cjs exports before
 * sbb-test.cjs is (re)loaded: sbb-test destructures launchOrConnect at load
 * time, and vi.mock does not intercept a CommonJS require().
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PUPPETEER_UTILS = path.join(REPO_ROOT, 'lib/puppeteer-utils.cjs');
const SBB_TEST = path.join(REPO_ROOT, 'sbb-test.cjs');

describe('sbb-test closes the browser when newPage fails (issue #5)', () => {
  /** @type {string} */
  let tmpDir;
  /** @type {string[]} */
  let origArgv;
  /** @type {any} */
  let utils;
  /** @type {any} */
  let origLaunchOrConnect;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbb-test-newpage-'));
    // WHY a cwd spy: sbb-test validates the input against process.cwd() and
    // writes its error log there; chdir is not allowed in vitest worker threads.
    vi.spyOn(process, 'cwd').mockReturnValue(tmpDir);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    origArgv = process.argv;
    utils = require(PUPPETEER_UTILS);
    origLaunchOrConnect = utils.launchOrConnect;
  });

  afterEach(() => {
    utils.launchOrConnect = origLaunchOrConnect;
    delete require.cache[require.resolve(SBB_TEST)];
    process.argv = origArgv;
    vi.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('shuts the launched browser down when browser.newPage() rejects', async () => {
    const svgPath = path.join(tmpDir, 'a.svg');
    fs.writeFileSync(
      svgPath,
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="5" height="5"/></svg>'
    );

    let closeCalls = 0;
    const fakeBrowser = {
      newPage: () => Promise.reject(new Error('newPage failed (stub)')),
      close: async () => {
        closeCalls++;
      },
      disconnect: () => {},
      // WHY a distinct endpoint: safeShutdown must treat this as a launched
      // browser (close), not as the shared one from $SBB_BROWSER_WS (disconnect).
      wsEndpoint: () => 'ws://127.0.0.1:1/devtools/browser/stub',
      process: () => null
    };
    utils.launchOrConnect = async () => fakeBrowser;

    delete require.cache[require.resolve(SBB_TEST)];
    const { main } = require(SBB_TEST);
    process.argv = ['node', SBB_TEST, svgPath, '--quiet'];

    await expect(main()).rejects.toThrow();
    expect(closeCalls).toBe(1);
  });
});
