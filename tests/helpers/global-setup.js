/**
 * Global Setup for Vitest — Shared Chromium Browser
 *
 * Launches ONE Chromium instance for the entire test run. Every test (vitest
 * worker) and every CLI subprocess invoked by tests connects to this single
 * instance via the WebSocket endpoint exposed in $SBB_BROWSER_WS.
 *
 * WHY THIS EXISTS:
 * - Each Chromium is 300-500MB RAM and 1-3s to launch.
 * - Without this, vitest at concurrency N spawns N Chromiums + each CLI
 *   subprocess spawns ANOTHER Chromium. Peak count: 30-45 instances at
 *   concurrency 15. macOS/Linux saturates GPU/IPC and the suite flakes.
 * - With this, peak Chromium count is exactly 1. Each test gets its own
 *   isolated tab (page) inside that single Chromium. Tabs are cheap:
 *   ~50-100MB RAM, ~50ms to open.
 *
 * CROSS-PLATFORM:
 * - WebSocket binds to 127.0.0.1:<random-free-port>; localhost-only so no
 *   firewall punching is required on macOS / Linux / Windows.
 * - Env var inheritance works identically on all three OSes — child
 *   processes spawned via execFile/spawn automatically inherit
 *   $SBB_BROWSER_WS.
 * - The browser binary is resolved by lib/ensure-browser.cjs findBrowser()
 *   (Puppeteer's Chrome or any installed Chromium-family browser).
 *
 * WHAT NOT TO DO:
 * - Don't bind to 0.0.0.0 (security: avoid exposing CDP to network)
 * - Don't reuse this for production code — production runs each CLI
 *   independently and benefits from fresh Chromium per invocation.
 * - Don't add `--remote-debugging-port=9222` (puppeteer picks a free port
 *   automatically; hardcoded port collides with user's running Chrome).
 *
 * Used by:
 * - vitest.config.js (globalSetup field)
 * - tests/helpers/browser-test.js (getBrowser() reads $SBB_BROWSER_WS)
 * - All sbb-*.cjs CLI tools (puppeteer-utils.cjs#launchOrConnect)
 */

import puppeteer from 'puppeteer';
import { ensureBrowserSync, findBrowser } from '../../lib/ensure-browser.cjs';
import { reapBrowserGroupOnExit } from '../../lib/puppeteer-utils.cjs';
import { PROTOCOL_TIMEOUT_MS } from '../../config/timeouts.js';
import { startMemoryGuard } from './memory-guard.js';

/**
 * Cross-platform Chromium launch arguments.
 *
 * Per-platform flags are chosen to maximize compatibility:
 * - --no-sandbox / --disable-setuid-sandbox: Required in Linux containers
 *   (Docker, GitHub Actions Ubuntu runners). Harmless on macOS/Windows.
 * - --disable-dev-shm-usage: Linux containers often have undersized /dev/shm
 *   (default 64MB). Without this flag, Chromium crashes on heavy SVG
 *   rendering. Harmless on macOS/Windows where shm sizing is generous.
 * - --disable-extensions / --disable-background-networking / etc.: Reduce
 *   memory footprint and noise; safe everywhere.
 * - --mute-audio / --no-first-run / --disable-default-apps: Prevent
 *   first-run wizards and audio init that have caused flakes in CI.
 *
 * @type {string[]}
 */
const CROSS_PLATFORM_BROWSER_ARGS = [
  '--no-sandbox',
  '--disable-setuid-sandbox',
  '--disable-dev-shm-usage',
  '--disable-extensions',
  '--disable-background-networking',
  '--disable-default-apps',
  '--disable-sync',
  '--disable-translate',
  '--metrics-recording-only',
  '--mute-audio',
  '--no-first-run',
  // Canvases in normal memory: GPU copies of the library's large canvases took
  // test runs past the RAM cap. Headless Linux CI has no GPU either. The library
  // itself keeps the GPU; SBB_TEST_GPU=1 makes the tests use it too.
  ...(process.env.SBB_TEST_GPU === '1' ? [] : ['--disable-accelerated-2d-canvas'])
];

/**
 * Module-level reference to the shared browser, used by teardown.
 * @type {import('puppeteer').Browser | null}
 */
let sharedBrowser = null;

/**
 * Launch the shared Chromium and expose its WebSocket endpoint via env var.
 *
 * @returns {Promise<() => Promise<void>>} Teardown function (called by vitest)
 */
export default async function globalSetup() {
  const startTime = Date.now();

  // RAM ceiling for the whole run (all test processes and browsers together).
  // WHY 4 GB local: local test runs once made a developer machine
  // unresponsive. CI runners are throwaway: there the guard only reports the peak.
  const capMb = Number(process.env.SBB_TEST_MEM_MB) || (process.env.CI ? Infinity : 4096);
  const memoryGuard = startMemoryGuard({ capMb });

  // Download Puppeteer's Chrome only when no Chromium-family browser is
  // installed (no-op otherwise, and with SVG_BBOX_SKIP_BROWSER_DOWNLOAD=1).
  ensureBrowserSync();

  // Detect the browser through the one finder (lib/ensure-browser.cjs,
  // TRDD-60I023AM): Puppeteer's bundled Chrome when downloaded, otherwise any
  // installed Chromium-family browser (Chrome, Chromium, Brave, Edge, ...).
  const detectedBrowser = findBrowser();

  /** @type {import('puppeteer').LaunchOptions} */
  const launchOptions = {
    headless: true,
    args: CROSS_PLATFORM_BROWSER_ARGS,
    // protocolTimeout governs single-CDP-call duration. 300s is a generous
    // ceiling that only triggers on real hangs (not contention), since the
    // tab-based architecture eliminates GPU/IPC saturation.
    protocolTimeout: PROTOCOL_TIMEOUT_MS,
    // Don't pipe — use WebSocket so child processes can connect.
    pipe: false
  };

  if (detectedBrowser && detectedBrowser.source !== 'puppeteer') {
    launchOptions.executablePath = detectedBrowser.path;
  }

  sharedBrowser = await puppeteer.launch(launchOptions);
  // WHY (TRDD-NMBE4SZ7): a browser helper that outlives Browser.close keeps this
  // process's pipes to the browser open, so vitest could not exit after teardown.
  reapBrowserGroupOnExit(sharedBrowser.process());

  // browser.wsEndpoint() returns "ws://127.0.0.1:<port>/devtools/browser/<uuid>"
  // — a URL that any process on the same machine can connect to via
  // puppeteer.connect({ browserWSEndpoint }).
  const wsEndpoint = sharedBrowser.wsEndpoint();

  // Expose to all child processes. process.env mutations propagate to
  // execFile/spawn'd subprocesses on macOS, Linux, AND Windows.
  process.env.SBB_BROWSER_WS = wsEndpoint;
  // WHY SVG_BBOX_NO_OPEN (TRDD-60I023AM): CLIs run by tests (e.g. sbb-compare
  // without --headless) must never open a browser window on the desktop;
  // browser-utils.cjs openInChrome() honors it. Inherited like SBB_BROWSER_WS.
  process.env.SVG_BBOX_NO_OPEN = '1';

  const elapsed = Date.now() - startTime;
  console.log(
    `[global-setup] Shared Chromium launched in ${elapsed}ms — wsEndpoint: ${wsEndpoint}`
  );

  // Vitest calls this teardown function after all tests complete.
  return async () => {
    if (sharedBrowser) {
      try {
        await sharedBrowser.close();
      } catch {
        // Browser may already be closed (e.g., crash during tests)
      }
      sharedBrowser = null;
    }
    delete process.env.SBB_BROWSER_WS;
    delete process.env.SVG_BBOX_NO_OPEN;
    const { peakMb } = memoryGuard.stop();
    console.log(`[global-setup] Peak test memory: ${peakMb} MB (cap ${capMb} MB)`);
  };
}
