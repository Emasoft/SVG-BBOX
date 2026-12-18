/**
 * Playwright configuration for E2E testing of HTML interactive features
 * Compatible with Playwright 1.x in ESM mode
 * @type {import('@playwright/test').PlaywrightTestConfig}
 */
import { createRequire } from 'module';
import { PLAYWRIGHT_TEST_TIMEOUT_MS, PLAYWRIGHT_ACTION_TIMEOUT_MS } from './config/timeouts.js';

const require = createRequire(import.meta.url);
const { findBrowser, listBrowsers } = require('./lib/ensure-browser.cjs');

/**
 * Browser settings for the chromium project, chosen by the one finder.
 *
 * WHY (TRDD-60I023AM): a hard-coded channel 'chrome' makes Playwright launch
 * Google Chrome stable and fail when it is not installed, so a machine with
 * only another Chromium-family browser (e.g. Brave) could not run the E2E
 * suite. Order: an explicit SVG_BBOX_BROWSER(_PATH)/PUPPETEER_EXECUTABLE_PATH
 * choice, then channel 'chrome' when Google Chrome is installed, then the
 * browser findBrowser() picks, then Playwright's own Chromium.
 *
 * @param {object} [detectOptions] - Detection overrides for lib/ensure-browser.cjs (tests)
 * @returns {{browserName: string, channel?: string, launchOptions?: {executablePath: string}}}
 */
export function chromiumProjectUse(detectOptions = {}) {
  const browser = findBrowser(detectOptions);
  if (!browser) {
    return { browserName: 'chromium' };
  }
  const explicit = browser.source === 'user-specified' || browser.source === 'user-selected';
  const chromeInstalled = listBrowsers(detectOptions).some(
    (/** @type {{id: string, source: string}} */ b) => b.id === 'chrome' && b.source === 'system'
  );
  if (!explicit && chromeInstalled) {
    return { browserName: 'chromium', channel: 'chrome' };
  }
  return { browserName: 'chromium', launchOptions: { executablePath: browser.path } };
}

export default {
  testDir: './tests/e2e',

  // Maximum time one test can run for (imported from centralized config)
  timeout: PLAYWRIGHT_TEST_TIMEOUT_MS,

  // Test execution settings
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  // One browser at a time: the local default (half the cores) starts that many
  // browsers at once. Raise it for one run with --workers.
  workers: 1,

  // Reporter to use
  reporter: [['html', { outputFolder: 'playwright-report', open: 'never' }], ['list']],

  // Shared settings for all projects
  use: {
    // Collect trace when retrying the failed test
    trace: 'on-first-retry',

    // Screenshots
    screenshot: 'only-on-failure',

    // Video
    video: 'retain-on-failure',

    // Viewport
    viewport: { width: 1280, height: 720 },

    // Ignore HTTPS errors for local testing
    ignoreHTTPSErrors: true,

    // Timeout for each action (e.g., click, fill) - imported from centralized config
    actionTimeout: PLAYWRIGHT_ACTION_TIMEOUT_MS
  },

  // Configure projects for major browsers
  projects: [
    {
      name: 'chromium',
      use: chromiumProjectUse()
    }
  ]
};
