/**
 * Centralized Timeout Configuration (ES Module)
 *
 * Single source of truth for ALL timeout values across the codebase.
 * Fixes DRY violation - timeout constants were duplicated across 10+ files.
 *
 * NOTE: No shebang in this file - it's imported by esbuild (Vitest's bundler).
 * Shebangs are only valid in files executed directly, not in ES modules.
 *
 * WHY centralize timeouts:
 * - Consistency: All tools use the same timeout values for the same operations
 * - Maintainability: Change timeout once, updates everywhere
 * - Discoverability: All timeout decisions documented in one place
 * - Testing: Easy to override timeouts in test environments
 *
 * WHAT NOT TO DO:
 * - Don't add timeouts to individual files (always import from here)
 * - Don't use magic numbers (30000, 60000, etc.) in code
 * - Don't create file-specific timeout constants (use semantic names)
 * - Don't skip documenting WHY each timeout has its specific value
 *
 * Usage (CommonJS):
 *   const { BROWSER_TIMEOUT_MS, FONT_TIMEOUT_MS } = require('./config/timeouts.cjs');
 *
 * Usage (ES Modules):
 *   import { BROWSER_TIMEOUT_MS, FONT_TIMEOUT_MS } from './config/timeouts.js';
 */

// ============================================================================
// Browser Operation Timeouts
// ============================================================================

/**
 * BROWSER_TIMEOUT_MS: 30 seconds
 *
 * WHY 30 seconds:
 * - Browser launch: 2-5 seconds (Chrome/Puppeteer startup)
 * - Page navigation: 1-3 seconds (loading HTML)
 * - DOM ready: <1 second (simple SVG pages)
 * - Safety margin: 20+ seconds for slow systems/CI
 *
 * Used for:
 * - page.setDefaultTimeout()
 * - page.setDefaultNavigationTimeout()
 * - page.goto({ timeout })
 * - page.waitForSelector({ timeout })
 *
 * WHAT NOT TO DO:
 * - Don't reduce below 20s (CI environments are slower than local dev)
 * - Don't increase arbitrarily (indicates real performance problems)
 * - Don't use different values per tool (browser behavior is consistent)
 */
const BROWSER_TIMEOUT_MS = 30000;

/**
 * FONT_TIMEOUT_MS: 8 seconds
 *
 * WHY 8 seconds:
 * - Font loading: 100-500ms per font (system fonts)
 * - Web fonts: 1-2 seconds per font (if network involved)
 * - Font discovery: 1-3 seconds (listing all system fonts)
 * - Safety margin: 4+ seconds for slow disks/networks
 *
 * Used for:
 * - Waiting for document.fonts.ready
 * - Font rendering completion delays
 * - FontFaceSet load events
 *
 * WHAT NOT TO DO:
 * - Don't reduce below 5s (font loading is network/disk dependent)
 * - Don't use BROWSER_TIMEOUT_MS (font ops are shorter than page ops)
 * - Don't skip waiting for fonts (causes incorrect bbox calculations)
 */
const FONT_TIMEOUT_MS = 8000;

/**
 * PROTOCOL_TIMEOUT_MS: 300 seconds
 *
 * WHY 300 seconds (Puppeteer's default is 30s — too short under load):
 * - Puppeteer protocolTimeout governs HOW LONG a single CDP RPC call may
 *   take before failing with "Runtime.callFunctionOn timed out". Examples
 *   of CDP calls: page.evaluate(), page.screenshot(), getComputedStyle.
 * - Default 30s is plenty when Chrome is the only thing on the box, but
 *   under heavy parallel load (3-5 vitest workers each spawning their
 *   own Puppeteer + Chromium), GPU and rendering bandwidth get
 *   contended. A "snapshot DOM and return JSON" call that normally
 *   takes 50ms can take 40-90s when Chrome is fighting for resources.
 * - Raised from 120s to 300s in commit 6e01281 as belt-and-suspenders,
 *   after the v1.2.1 release still flaked at 120s (concurrency 2). It is
 *   a ceiling for the rare genuine hang: under normal load CDP calls
 *   finish in <1s, so a higher ceiling costs nothing in the normal case.
 *   It is NOT tied to TEST_TIMEOUT_MS (240s) — a CDP call that runs past
 *   the test budget fails the test through vitest first.
 * - v1.2.1 release attempts hit this at 30s default — failures were
 *   "Runtime.callFunctionOn timed out" inside sbb-extract.cjs and
 *   "Hook timed out in 180000ms" inside html-preview-rendering.test.js
 *   (the hook waited on browser.newPage() which timed out internally).
 *
 * Used for:
 * - Puppeteer launch options (protocolTimeout field)
 *
 * WHAT NOT TO DO:
 * - Don't omit this option from puppeteer.launch() — Puppeteer's 30s
 *   default IS the bug we're fixing.
 * - Don't reduce below 60s — flake risk under load is a strong dollar
 *   cost in CI minutes; 300s headroom buys reliability cheaply.
 */
const PROTOCOL_TIMEOUT_MS = 300000;

// ============================================================================
// CLI Operation Timeouts
// ============================================================================

/**
 * CLI_TIMEOUT_MS: 30 seconds
 *
 * WHY 30 seconds:
 * - Same rationale as BROWSER_TIMEOUT_MS
 * - CLI tools internally launch browsers with same constraints
 * - Tests need to wait for tool completion (browser launch + operation)
 *
 * Used for:
 * - execFile timeout when running CLI tools
 * - Test timeout for CLI integration tests
 *
 * WHAT NOT TO DO:
 * - Don't use different values for CLI vs browser (they're the same operation)
 * - Don't reduce timeout for "fast" CLI operations (startup overhead is constant)
 */
const CLI_TIMEOUT_MS = 30000;

// ============================================================================
// Git Operation Timeouts
// ============================================================================

/**
 * GIT_DIFF_TIMEOUT_MS: 30 seconds
 *
 * WHY 30 seconds:
 * - Normal git diff: <1 second (typical changesets)
 * - Large repos: 2-5 seconds (thousands of files)
 * - Network-mounted repos: 5-10 seconds (NFS/SMB latency)
 * - Corrupted .git: Can hang forever (timeout essential)
 * - Safety margin: 15+ seconds for edge cases
 *
 * Used for:
 * - git diff --name-only (working directory changes)
 * - git diff --cached --name-only (staged changes)
 *
 * WHAT NOT TO DO:
 * - Don't assume git is always fast (can hang on network issues)
 * - Don't skip timeouts for "fast" git commands (corruption can hang any command)
 * - Don't increase timeout to "fix" slow repos (fix the underlying issue)
 */
const GIT_DIFF_TIMEOUT_MS = 30000;

// ============================================================================
// Test Execution Timeouts
// ============================================================================

/**
 * TEST_TIMEOUT_MS: 240 seconds
 *
 * WHY 240 seconds (was 120):
 * - Integration tests use CLI_EXEC_TIMEOUT (CLI_TIMEOUT_MS * 2 = 60s) for the
 *   CLI subprocess. If TEST_TIMEOUT_MS is also 60s, vitest's test timeout
 *   races the CLI subprocess timeout — vitest wins (kills the test) before
 *   the CLI process can complete cleanly, even when the CLI would have
 *   finished in time. Setting TEST_TIMEOUT_MS to a multiple of
 *   CLI_EXEC_TIMEOUT gives the CLI its full subprocess budget PLUS test
 *   setup/assertion overhead.
 * - The four `sbb-inkscape-*` tools now apply up to 5 s of startup jitter
 *   under VITEST/CI to stagger parallel inkscape launches and avoid the
 *   font-cache lock-contention flake (see lib/inkscape-utils.cjs).
 *   The inkscape binary itself can take 60–90 s for the first cold launch
 *   on font-heavy systems (10 000+ fonts on macOS); the per-call
 *   inkscape timeout was bumped to 2–3 minutes (see
 *   INKSCAPE_*_TIMEOUT_MS in lib/inkscape-utils.cjs). 240 s vitest
 *   timeout covers (jitter + cold-launch + actual work + assertion
 *   overhead) with comfortable headroom.
 * - Under heavy parallel load (vitest concurrency 5, browser pool 2-3),
 *   tests queue waiting for browser slots. A queued test can wait 30-60 s
 *   for a browser before its CLI subprocess even starts.
 * - v1.2.1 release blocked at 60s by exactly this race; 120 s blocked again
 *   for inkscape parallel-launch flakes during the v1.3.0 release. 240 s
 *   is the new empirical floor that survives the full integration suite
 *   under release-script load with the inkscape staggering in place.
 *
 * Reduced from 30 minutes (1800000ms) - original was far too conservative.
 * If a test takes >240 s, it indicates a real problem (hanging browser,
 * infinite loop, missing browser-pool slot release, or a misconfigured
 * inkscape jitter override).
 *
 * Used for:
 * - vitest testTimeout configuration
 *
 * WHAT NOT TO DO:
 * - Don't increase to hide slow tests (fix the test instead)
 * - Don't reduce below 2× CLI_EXEC_TIMEOUT (race condition returns)
 * - Don't use same timeout for unit vs integration tests (different characteristics)
 */
const TEST_TIMEOUT_MS = 240000;

/**
 * HOOK_TIMEOUT_MS: 120 seconds
 *
 * WHY 120 seconds (was 60):
 * - beforeAll/afterAll hooks launch shared browsers and discover system
 *   fonts. Under release-script load (multiple test files running serially
 *   right after a fresh build), the first beforeAll can take 30-90s as
 *   Puppeteer warms up, font cache rebuilds, and browser pool initializes.
 * - Same race-condition rationale as TEST_TIMEOUT_MS: must exceed any
 *   CLI subprocess timeout invoked from within a hook.
 * - It is half of TEST_TIMEOUT_MS (240s): TEST_TIMEOUT_MS was raised from
 *   120s to 240s for inkscape cold launches inside test bodies (commit
 *   d035855) and this value was not raised with it.
 *
 * Used for:
 * - vitest hookTimeout configuration (beforeAll, afterAll, beforeEach, afterEach)
 *
 * WHAT NOT TO DO:
 * - Don't reduce below the longest CLI subprocess timeout a hook invokes
 *   (CLI_EXEC_TIMEOUT, 60s) — the race condition returns
 * - Don't do heavy work in hooks (keep them fast, use lazy initialization)
 */
const HOOK_TIMEOUT_MS = 120000;

/**
 * PLAYWRIGHT_TEST_TIMEOUT_MS: 120 seconds
 *
 * WHY 120 seconds:
 * - E2E tests are longer than unit tests (multiple page interactions)
 * - Browser launch: 2-5 seconds
 * - Page navigations: 2-5 seconds each
 * - Multiple user interactions: 1-2 seconds each
 * - Assertions and waits: variable
 * - Safety margin: 60+ seconds for slow CI
 *
 * Used for:
 * - Playwright test timeout configuration
 *
 * WHAT NOT TO DO:
 * - Don't reduce below 60s (E2E tests need time for full flows)
 * - Don't increase arbitrarily (indicates flaky or slow tests)
 */
const PLAYWRIGHT_TEST_TIMEOUT_MS = 120000;

/**
 * PLAYWRIGHT_ACTION_TIMEOUT_MS: 10 seconds
 *
 * WHY 10 seconds:
 * - Individual actions (click, fill, etc.) should be fast
 * - Element should be ready within 2-3 seconds
 * - Safety margin for slow rendering
 *
 * Used for:
 * - Playwright actionTimeout (click, fill, etc.)
 *
 * WHAT NOT TO DO:
 * - Don't increase above 30s (indicates selector issues)
 * - Don't reduce below 5s (animations may need time)
 */
const PLAYWRIGHT_ACTION_TIMEOUT_MS = 10000;

/**
 * VITEST_RUN_TIMEOUT_MS: 25 minutes (1500 seconds)
 *
 * UPDATE: a run-all vitest run exceeded the old 10 minute cap on the CI run of ec128cf: it
 * was killed and the step ended with "Command failed" and no summary. The suite's
 * real duration on CI is not measured yet. Stays below the 30 minute Test job limit.
 *
 * WHY 10 minutes:
 * - Entire vitest process timeout (not individual tests)
 * - Covers:
 *   * Vitest startup: 1-2 seconds
 *   * Test file discovery: 1-2 seconds
 *   * All tests execution: several minutes; a run-all run exceeded 10 (see UPDATE)
 *   * Coverage generation: 10-30 seconds (if enabled)
 * - Prevents infinite hangs when vitest itself deadlocks
 *
 * Used for:
 * - execFile timeout when running `npx vitest` in test-selective.cjs
 *
 * WHAT NOT TO DO:
 * - Don't use for individual test timeouts (use TEST_TIMEOUT_MS)
 * - Don't reduce if full test suite takes longer (indicates test suite bloat)
 * - Don't raise it again to hide a slow suite without measuring its duration first
 */
const VITEST_RUN_TIMEOUT_MS = 1500000; // 25 min: raised from 10 min, the suite outgrew it (TRDD-HYW6HHP5)

// ============================================================================
// File Locking Timeouts
// ============================================================================

/**
 * LOCK_TIMEOUT_SECONDS: 300 seconds (5 minutes)
 *
 * WHY 5 minutes:
 * - Pre-commit hook typical runtime: 30-60 seconds (with selective testing)
 * - Pre-commit hook worst case: 2-3 minutes (full test suite)
 * - Safety margin: 2+ minutes for slow systems
 * - Prevents infinite waits if first commit gets stuck
 *
 * Used for:
 * - flock -w timeout in pre-commit hook
 * - Prevents race conditions when multiple commits run simultaneously
 *
 * WHAT NOT TO DO:
 * - Don't reduce below 2 minutes (full test suite needs time)
 * - Don't increase above 10 minutes (indicates stuck process, should fail fast)
 * - Don't skip file locking (race conditions will occur)
 */
const LOCK_TIMEOUT_SECONDS = 300;

// ============================================================================
// Chrome Pool Configuration
// ============================================================================

/**
 * MAX_CONCURRENT_BROWSERS: Maximum simultaneous Chrome instances
 *
 * WHY 3 for local, 2 for CI:
 * - Each Chrome instance: 100-300MB RAM
 * - Local dev machines: 8-16GB RAM typical, can handle 3 instances
 * - CI runners: 4-8GB RAM typical, more constrained
 * - Diminishing returns above 3 (disk I/O becomes bottleneck)
 *
 * Override with: SVG_BBOX_MAX_BROWSERS environment variable
 *
 * Used for:
 * - Chrome pool manager concurrent limit
 * - Test parallelism throttling
 *
 * WHAT NOT TO DO:
 * - Don't set >5 (memory exhaustion likely)
 * - Don't set to 1 (tests become very slow)
 * - Don't ignore CI constraints (will cause OOM kills)
 */
const MAX_CONCURRENT_BROWSERS = parseInt(process.env.SVG_BBOX_MAX_BROWSERS || '3', 10);

/**
 * MAX_CONCURRENT_BROWSERS_CI: Maximum for CI environments
 *
 * WHY 2:
 * - GitHub Actions runners: 7GB RAM, shared with other processes
 * - More conservative to prevent resource exhaustion
 * - CI jobs run in isolation, can't recover from OOM
 */
const MAX_CONCURRENT_BROWSERS_CI = 2;

/**
 * BROWSER_IDLE_TIMEOUT_MS: How long idle browsers live before cleanup
 *
 * WHY 30 seconds:
 * - Long enough to reuse between related tests
 * - Short enough to free resources when not needed
 * - Balance between startup cost and memory usage
 *
 * Override with: SVG_BBOX_BROWSER_IDLE_TIMEOUT environment variable
 */
const BROWSER_IDLE_TIMEOUT_MS = parseInt(process.env.SVG_BBOX_BROWSER_IDLE_TIMEOUT || '30000', 10);

/**
 * BROWSER_MAX_USE_TIME_MS: Maximum time a browser can be held
 *
 * WHY 5 minutes:
 * - No single test should take >5 minutes
 * - Prevents runaway tests from hogging browsers
 * - Safety valve for stuck operations
 *
 * Override with: SVG_BBOX_BROWSER_MAX_USE_TIME environment variable
 */
const BROWSER_MAX_USE_TIME_MS = parseInt(process.env.SVG_BBOX_BROWSER_MAX_USE_TIME || '300000', 10);

/**
 * GUARDIAN_INTERVAL_MS: How often pool guardian runs
 *
 * WHY 5 seconds:
 * - Frequent enough to catch stuck browsers quickly
 * - Rare enough to not waste CPU cycles
 *
 * Override with: SVG_BBOX_GUARDIAN_INTERVAL environment variable
 */
const GUARDIAN_INTERVAL_MS = parseInt(process.env.SVG_BBOX_GUARDIAN_INTERVAL || '5000', 10);

// ============================================================================
// Exports (ES Modules)
// ============================================================================

export {
  // Browser operations
  BROWSER_TIMEOUT_MS,
  FONT_TIMEOUT_MS,
  PROTOCOL_TIMEOUT_MS,
  // CLI operations
  CLI_TIMEOUT_MS,
  // Git operations
  GIT_DIFF_TIMEOUT_MS,
  // Test execution
  TEST_TIMEOUT_MS,
  HOOK_TIMEOUT_MS,
  PLAYWRIGHT_TEST_TIMEOUT_MS,
  PLAYWRIGHT_ACTION_TIMEOUT_MS,
  VITEST_RUN_TIMEOUT_MS,
  // File locking
  LOCK_TIMEOUT_SECONDS,
  // Chrome pool
  MAX_CONCURRENT_BROWSERS,
  MAX_CONCURRENT_BROWSERS_CI,
  BROWSER_IDLE_TIMEOUT_MS,
  BROWSER_MAX_USE_TIME_MS,
  GUARDIAN_INTERVAL_MS
};
