import { defineConfig } from 'vitest/config';
import { TEST_TIMEOUT_MS, HOOK_TIMEOUT_MS } from './config/timeouts.js';

// Parallel execution configuration
// WHY so low on a developer machine: every test file and every concurrent test
// spawns CLI node processes (and some launch their own browser), so the shared
// Chromium of tests/helpers/global-setup.js is only part of the memory used.
// The user reported that local test runs filled the RAM of a 64 GB machine;
// unbounded parallelism (one worker per core, 15 concurrent tests) is the
// likely cause, not a proven one. CI runners are throwaway and keep the higher
// values. tests/helpers/memory-guard.js enforces the RAM ceiling.
//
// Override with VITEST_MAX_WORKERS (read by vitest itself) and
// VITEST_MAX_CONCURRENT_TESTS.
const MAX_CONCURRENT_TESTS = parseInt(
  process.env.VITEST_MAX_CONCURRENT_TESTS || (process.env.CI ? '15' : '2'),
  10
);
const LOCAL_PARALLELISM = 2;

// Generate timestamped log filename for test output
// Format: tests/logs/vitest-YYYY-MM-DD-HH-MM-SS.log
const getLogFilename = () => {
  const now = new Date();
  const timestamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
  return `tests/logs/vitest-${timestamp}.log`;
};

export default defineConfig({
  test: {
    // Test environment
    environment: 'node',

    // Global test timeout
    testTimeout: TEST_TIMEOUT_MS,

    // Hook timeout (browser launch + font discovery)
    hookTimeout: HOOK_TIMEOUT_MS,

    // Teardown timeout - maximum time for afterAll/afterEach hooks
    // If teardown takes longer, vitest will force terminate
    // This prevents infinite hangs when browser.close() gets stuck
    teardownTimeout: 30000, // 30 seconds max for cleanup

    // Globals
    globals: true,

    // Coverage configuration
    // Browser-only code (SvgVisualBBox.js) runs via Puppeteer and cannot be measured by V8.
    // Only server-side code (CLI tools, security utils) is covered.
    coverage: {
      provider: 'v8',
      // Coverage files converted at once. Spread, not `undefined`: an explicit
      // undefined would replace vitest's default in CI.
      ...(process.env.CI ? {} : { processingConcurrency: LOCAL_PARALLELISM }),
      reporter: ['text', 'json', 'html', 'lcov'],
      include: ['lib/**/*.cjs', 'sbb-*.cjs'],
      exclude: [
        'tests/**',
        'node_modules/**',
        'coverage/**',
        'test-results/**',
        'playwright-report/**',
        'samples/**',
        'docs_dev/**',
        'scripts_dev/**',
        'libs_dev/**',
        'examples_dev/**',
        '**/*.test.js',
        '**/*.spec.js',
        // Browser-only code - runs in Puppeteer, can't be measured by V8
        'SvgVisualBBox.js',
        'SvgVisualBBox.min.js'
      ]
      // NOTE: Coverage thresholds removed - browser-only code can't be measured by V8.
      // The actual functionality is thoroughly tested via E2E tests using Playwright.
    },

    // Test include patterns
    include: ['tests/**/*.test.js', 'tests/**/*.spec.js'],

    // Test exclude patterns
    // IMPORTANT: E2E tests (tests/e2e/*.spec.js) are excluded because they use Playwright
    // and must be run via `pnpm run test:e2e` (playwright test), not Vitest.
    // Running Playwright tests through Vitest causes "two different versions of @playwright/test" errors.
    exclude: [
      'node_modules/**',
      'coverage/**',
      'test-results/**',
      'playwright-report/**',
      '**/node_modules/**',
      '**/.{idea,git,cache,output,temp}/**',
      'tests/e2e/**' // Playwright E2E tests - run separately via test:e2e
    ],

    // Reporter configuration
    // - 'verbose' for console output (always)
    // - 'json' writes a structured log file for offline analysis. WHY in CI:
    //   the verbose reporter's interleaved parallel output frequently gets
    //   truncated mid-stream by the GitHub Actions log captor, leaving no
    //   "Test Files X failed" summary anywhere — making failures
    //   undebuggable. The JSON log is a deterministic, complete record.
    reporters: ['verbose', 'json'],

    // Output file for JSON reporter (timestamped log file).
    // In CI we still produce this file; it's tiny vs the verbose stream
    // and is the source of truth when the captured stdout is incomplete.
    outputFile: getLogFilename(),

    // Disable isolation for faster tests
    isolate: true,

    // Pool options for parallel execution
    // WORKAROUND: Using 'threads' instead of 'forks' to avoid Vitest 4.0.14 worker fork crash bug
    // See: https://github.com/vitest-dev/vitest/issues/...
    pool: 'threads',

    // Max concurrent tests
    maxConcurrency: MAX_CONCURRENT_TESTS,

    // Test files run at once (vitest's default is one per core, minus one)
    ...(process.env.CI ? {} : { maxWorkers: LOCAL_PARALLELISM }),

    // Retry failed tests — 2 retries (3 total attempts) everywhere.
    // WHY: A handful of integration tests depend on Puppeteer browser-pool
    //   timing and on system font availability for CJK / Arabic / web-font
    //   fallback rendering. They pass deterministically when re-run alone
    //   but flake under load — both in CI's RAM-constrained parallel slice
    //   (SVG_BBOX_MAX_BROWSERS=2) AND in local full-suite runs (the release
    //   script's pre-publish phase, which exercises ~640 tests at once
    //   when package.json or another global file changes).
    //   v1.2.1 release attempt 1 hit exactly this: 7 flaky tests blocked
    //   the publish even though the FBF code under change was 100% green.
    //   2 retries is the standard mitigation; broken tests still fail
    //   loudly across all attempts. The slowdown on green runs is
    //   essentially zero (retries only fire on failure).
    retry: 2,

    // WHY bail: 0 always: Previously used bail: 1 in CI to fail fast, but this caused
    // only the first failure to be visible in CI logs. With bail: 0, all tests run
    // and we see ALL failures, making debugging much easier.
    // The trade-off (slightly longer CI time on failure) is worth the debugging clarity.
    bail: 0,

    // Sequence
    sequence: {
      shuffle: false
    },

    // Global setup and teardown for the shared Chromium.
    // - globalSetup launches ONE Chromium for the whole test run, exports
    //   its WebSocket endpoint via $SBB_BROWSER_WS, and returns the teardown
    //   function that closes it at the end (vitest runs a function returned by
    //   globalSetup as its teardown). All CLI subprocesses and test helpers
    //   connect to this shared instance. See tests/helpers/global-setup.js for
    //   cross-platform notes (macOS, Linux, Windows handling).
    // WHY no globalTeardown key (TRDD-HYW6HHP5): vitest has no such option, so
    // tests/helpers/global-teardown.js never ran. It is not wired back in: its
    // pkill -f 'chrome.*--headless' killed every headless Chrome on the machine,
    // not only the ones this run started. The teardown returned by globalSetup
    // closes this run's browser, and reapBrowserGroupOnExit kills its helpers.
    globalSetup: './tests/helpers/global-setup.js',

    passWithNoTests: true
  }
});
