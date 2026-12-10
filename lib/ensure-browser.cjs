#!/usr/bin/env node
/**
 * Finds a Chromium-family browser for puppeteer
 * Downloads Chrome automatically on first use only when no browser is found
 *
 * BROWSER SUPPORT:
 * Chrome (stable, beta, dev, canary), Chromium, Brave (stable, beta,
 * nightly), Microsoft Edge (stable, beta, dev), Vivaldi, Opera and Arc, on
 * macOS, Linux/BSD and Windows. Firefox and Safari are NOT supported.
 *
 * DETECTION ORDER (see findBrowser):
 * 1. SVG_BBOX_BROWSER_PATH, PUPPETEER_EXECUTABLE_PATH
 * 2. SVG_BBOX_BROWSER=<id> (an id from BROWSER_IDS)
 * 3. Puppeteer's bundled Chrome (if downloaded)
 * 4. CHROME_PATH, CHROME_BIN
 * 5. System-installed browsers, in BROWSER_TABLE order
 * 6. Playwright's cached Chromium
 * 7. If none found, download puppeteer's Chrome (unless disabled)
 *
 * ENVIRONMENT VARIABLES:
 * - SVG_BBOX_SKIP_BROWSER_DOWNLOAD=1  - Skip automatic Chrome download
 * - SVG_BBOX_BROWSER_PATH=/path/to/chrome - Use specific browser executable (absolute)
 * - PUPPETEER_EXECUTABLE_PATH - Same, lower precedence
 * - SVG_BBOX_BROWSER=brave - Use an installed browser by id
 * - CHROME_PATH, CHROME_BIN - Absolute paths, ranked below the bundled Chrome
 *
 * @module ensure-browser
 */

'use strict';

const { execSync, execFileSync } = require('child_process');
const os = require('os');
const path = require('path');
const fs = require('fs');
const { createRequire } = require('module');

// ============================================================================
// Configuration
// ============================================================================

/**
 * Maximum retries for browser download
 * @type {number}
 */
const MAX_DOWNLOAD_RETRIES = 3;

/**
 * Delay between retries in milliseconds
 * @type {number}
 */
const RETRY_DELAY_MS = 2000;

/**
 * Check if browser auto-download is disabled
 * @param {Record<string, string|undefined>} [env] - Environment (default: process.env)
 * @returns {boolean} True if download should be skipped
 */
function isDownloadDisabled(env = process.env) {
  return (
    env.SVG_BBOX_SKIP_BROWSER_DOWNLOAD === '1' || env.SVG_BBOX_SKIP_BROWSER_DOWNLOAD === 'true'
  );
}

/**
 * Get user-specified browser path from environment
 * Returns SVG_BBOX_BROWSER_PATH, else PUPPETEER_EXECUTABLE_PATH, unvalidated.
 * WHY not CHROME_PATH/CHROME_BIN: they rank below SVG_BBOX_BROWSER and the
 * bundled browser in findBrowser(), so they are not an override of the user's
 * choice. Use findBrowser() to learn which browser will actually be launched.
 * @param {Record<string, string|undefined>} [env] - Environment (default: process.env)
 * @returns {string|null} Path to browser or null
 */
function getUserSpecifiedBrowserPath(env = process.env) {
  for (const name of PRIMARY_PATH_ENV_VARS) {
    const value = env[name];
    if (value) {
      return value;
    }
  }
  return null;
}

// ============================================================================
// Browser Detection Paths
// ============================================================================

/**
 * Common Chrome executable paths by platform
 * SUPPORTED PLATFORMS: darwin, linux, win32, openbsd, freebsd
 * @type {Record<string, string[]>}
 */
const CHROME_PATHS = {
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
    // Cross-platform: Use path.join() for user home directory paths
    ...(process.env.HOME
      ? [path.join(process.env.HOME, 'Applications/Google Chrome.app/Contents/MacOS/Google Chrome')]
      : [])
  ],
  linux: [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chrome',
    '/opt/google/chrome/chrome',
    '/opt/google/chrome/google-chrome'
  ],
  win32: [
    // Windows paths must use backslashes - use string concatenation to preserve them
    // Provide fallback paths when env vars aren't set (e.g., running tests on non-Windows)
    (process.env.LOCALAPPDATA || 'C:\\Users\\Default\\AppData\\Local') +
      '\\Google\\Chrome\\Application\\chrome.exe',
    (process.env.PROGRAMFILES || 'C:\\Program Files') + '\\Google\\Chrome\\Application\\chrome.exe',
    (process.env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)') +
      '\\Google\\Chrome\\Application\\chrome.exe'
  ],
  // OpenBSD - packages installed to /usr/local
  openbsd: ['/usr/local/bin/chrome', '/usr/local/bin/google-chrome'],
  // FreeBSD - similar to OpenBSD
  freebsd: ['/usr/local/bin/chrome', '/usr/local/bin/google-chrome']
};

/**
 * Common Chromium executable paths by platform
 * WHY: Many Linux distros (Debian, Ubuntu) ship Chromium instead of Chrome
 * SUPPORTED PLATFORMS: darwin, linux, win32, openbsd, freebsd
 * @type {Record<string, string[]>}
 */
const CHROMIUM_PATHS = {
  darwin: [
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    // Cross-platform: Use path.join() for user home directory paths
    ...(process.env.HOME
      ? [path.join(process.env.HOME, 'Applications/Chromium.app/Contents/MacOS/Chromium')]
      : [])
  ],
  linux: [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/usr/lib/chromium/chromium',
    '/usr/lib/chromium-browser/chromium-browser'
  ],
  win32: [
    // Windows paths must use backslashes - use string concatenation to preserve them
    // Provide fallback paths when env vars aren't set (e.g., running tests on non-Windows)
    (process.env.LOCALAPPDATA || 'C:\\Users\\Default\\AppData\\Local') +
      '\\Chromium\\Application\\chrome.exe',
    (process.env.PROGRAMFILES || 'C:\\Program Files') + '\\Chromium\\Application\\chrome.exe'
  ],
  // OpenBSD - Chromium is common as it's in ports
  openbsd: ['/usr/local/bin/chromium', '/usr/local/bin/chromium-browser'],
  // FreeBSD - Chromium is common as it's in ports/packages
  freebsd: ['/usr/local/bin/chromium', '/usr/local/bin/chromium-browser']
};

// ============================================================================
// Path Utilities
// ============================================================================

/**
 * Resolve symlinks and verify executable exists
 * @param {string} execPath - Path to check
 * @returns {string|null} - Resolved real path or null if invalid
 */
function resolveExecutablePath(execPath) {
  if (!execPath) return null;

  try {
    // Check if path exists
    if (!fs.existsSync(execPath)) {
      return null;
    }

    // Resolve symlinks to get real path
    const realPath = fs.realpathSync(execPath);

    // Verify the resolved path exists and is a file
    const stats = fs.statSync(realPath);
    if (!stats.isFile()) {
      return null;
    }

    // On Unix, check if executable
    if (process.platform !== 'win32') {
      try {
        fs.accessSync(realPath, fs.constants.X_OK);
      } catch {
        // Not executable
        return null;
      }
    }

    return realPath;
  } catch {
    // Path resolution failed (broken symlink, permission issues, etc.)
    return null;
  }
}

/**
 * Find an executable in the given paths, resolving symlinks
 * @param {string[]} paths - Array of paths to check
 * @returns {string|null} - Path to executable or null if not found
 */
function findExecutable(paths) {
  for (const execPath of paths) {
    const resolved = resolveExecutablePath(execPath);
    if (resolved) {
      return execPath; // Return original path (may be symlink)
    }
  }
  return null;
}

/**
 * Validate that a browser path is usable
 * @param {string} browserPath - Path to validate
 * @returns {{valid: boolean, error?: string}} - Validation result
 */
function validateBrowserPath(browserPath) {
  if (!browserPath) {
    return { valid: false, error: 'Browser path is empty' };
  }

  if (!fs.existsSync(browserPath)) {
    return { valid: false, error: `Browser not found at: ${browserPath}` };
  }

  try {
    const realPath = fs.realpathSync(browserPath);
    const stats = fs.statSync(realPath);

    if (!stats.isFile()) {
      return { valid: false, error: `Not a file: ${browserPath}` };
    }

    // On Unix, check executable permission
    if (process.platform !== 'win32') {
      fs.accessSync(realPath, fs.constants.X_OK);
    }

    return { valid: true };
  } catch (err) {
    const error = /** @type {Error} */ (err);
    return { valid: false, error: `Invalid browser path: ${error.message}` };
  }
}

// ============================================================================
// Browser Detection
// ============================================================================

/**
 * Check if puppeteer's bundled browser is installed
 *
 * WHY not puppeteer.executablePath() (puppeteer 26 upgrade): since puppeteer 25
 * it returns a Promise (its configuration is loaded asynchronously), while this
 * function and every caller (findBrowser, ensureBrowserSync) are synchronous.
 * Passing the Promise on made this always return null, so the bundled Chrome
 * was never detected. The path is recomputed synchronously the way puppeteer's
 * BrowserLauncher.resolveExecutablePath does: cache dir from PUPPETEER_CACHE_DIR
 * (default ~/.cache/puppeteer), build id from PUPPETEER_CHROME_VERSION (default
 * PUPPETEER_REVISIONS.chrome), then computeExecutablePath of @puppeteer/browsers.
 * PUPPETEER_EXECUTABLE_PATH is not read here: findBrowser() step 1 handles it.
 * Not covered: cacheDirectory / chrome.version / executablePath set in a
 * puppeteer config FILE (.puppeteerrc*, package.json "puppeteer"); only the
 * async loader reads those.
 * WHY createRequire from puppeteer's own path: @puppeteer/browsers is
 * puppeteer's dependency, not ours; resolving it from puppeteer's location
 * gets the copy puppeteer itself uses, never a phantom hoisted one.
 * @returns {string|null} - Path to puppeteer's browser or null
 */
function getPuppeteerBrowserPath() {
  try {
    const puppeteerEntry = require.resolve('puppeteer');
    // PUPPETEER_REVISIONS is exported at runtime but missing from puppeteer's public
    // .d.ts (internal), hence the cast through unknown.
    const { PUPPETEER_REVISIONS } = /** @type {{PUPPETEER_REVISIONS: {chrome: string}}} */ (
      /** @type {unknown} */ (require('puppeteer'))
    );
    const { computeExecutablePath } = createRequire(puppeteerEntry)('@puppeteer/browsers');
    const browserPath = computeExecutablePath({
      cacheDir: process.env.PUPPETEER_CACHE_DIR || path.join(os.homedir(), '.cache', 'puppeteer'),
      browser: 'chrome',
      buildId: process.env.PUPPETEER_CHROME_VERSION || PUPPETEER_REVISIONS.chrome
    });
    if (resolveExecutablePath(browserPath)) {
      return browserPath;
    }
  } catch {
    // Puppeteer browser not downloaded yet
  }
  return null;
}

/**
 * Find system-installed Chrome
 * @returns {string|null} - Path to Chrome or null
 */
function findSystemChrome() {
  const platform = process.platform;
  const paths = CHROME_PATHS[platform] || [];
  return findExecutable(paths);
}

/**
 * Find system-installed Chromium
 * WHY: Linux distros like Debian/Ubuntu often only have Chromium
 * @returns {string|null} - Path to Chromium or null
 */
function findSystemChromium() {
  const platform = process.platform;
  const paths = CHROMIUM_PATHS[platform] || [];
  return findExecutable(paths);
}

// ============================================================================
// Chromium-family browser table
// ============================================================================

/**
 * @typedef {Object} DetectOptions
 * @property {string} [platform] - Platform to detect for (default: process.platform)
 * @property {string} [home] - Home directory (default: os.homedir())
 * @property {Record<string, string|undefined>} [env] - Environment (default: process.env)
 * @property {() => (string|null)} [bundled] - Lookup of Puppeteer's bundled browser
 * @property {(p: string) => (string|null)} [resolveExecutable] - Executable check for
 *   table and Playwright paths (default: resolveExecutablePath)
 */

/**
 * @typedef {Object} BrowserInfo
 * @property {string} path - Executable path
 * @property {string} source - 'user-specified' | 'user-selected' | 'puppeteer' | 'system' | 'playwright'
 * @property {string} id - Table id ('custom' for an explicit path outside the table)
 * @property {string} label - Human-readable name
 * @property {string} [envVar] - Variable that supplied an explicit path
 */

/**
 * @typedef {Object} BrowserCandidate
 * @property {string} id
 * @property {string} label
 * @property {string[]} paths - Candidate executable paths, most likely first
 */

/**
 * @typedef {Object} BrowserTableEntry
 * @property {string} id
 * @property {string} label
 * @property {string[]} mac - App names; the executable is <dir>/<name>.app/Contents/MacOS/<name>
 * @property {string[]} linuxNames - Executable names looked up on PATH
 * @property {string[]} linuxPaths - Absolute fallbacks (mostly /opt)
 * @property {Array<[string[], string]>} win - [base env vars, path below the base]
 */

/**
 * svg-bbox's and Puppeteer's own browser path variables; they outrank
 * SVG_BBOX_BROWSER and the bundled browser.
 * @type {string[]}
 */
const PRIMARY_PATH_ENV_VARS = ['SVG_BBOX_BROWSER_PATH', 'PUPPETEER_EXECUTABLE_PATH'];

/**
 * Generic browser path variables (CI images set CHROME_BIN); they rank below
 * the bundled browser. See findBrowser() for why.
 * @type {string[]}
 */
const SECONDARY_PATH_ENV_VARS = ['CHROME_PATH', 'CHROME_BIN'];

/**
 * Every explicit browser path variable, in getUserSpecifiedBrowserPath() order.
 * @type {string[]}
 */
const EXPLICIT_PATH_ENV_VARS = [...PRIMARY_PATH_ENV_VARS, ...SECONDARY_PATH_ENV_VARS];

/** PATH used on Linux/BSD when the environment has none. */
const DEFAULT_UNIX_PATH = '/usr/local/bin:/usr/bin:/bin:/snap/bin';

const WIN_ALL = ['LOCALAPPDATA', 'PROGRAMFILES', 'PROGRAMFILES(X86)'];

/**
 * Every Chromium-family browser svg-bbox knows, in system-detection order.
 * VERIFIED: only the macOS Brave path ("/Applications/Brave Browser.app/
 * Contents/MacOS/Brave Browser", Puppeteer 24.35 drives it). Every other path
 * below follows the vendor's documented or usual install layout and is
 * UNVERIFIED on a real machine.
 * @type {BrowserTableEntry[]}
 */
const BROWSER_TABLE = [
  {
    id: 'chrome',
    label: 'Google Chrome',
    mac: ['Google Chrome'],
    linuxNames: ['google-chrome', 'google-chrome-stable', 'chrome'],
    linuxPaths: ['/opt/google/chrome/chrome', '/opt/google/chrome/google-chrome'],
    win: [[WIN_ALL, 'Google\\Chrome\\Application\\chrome.exe']]
  },
  {
    id: 'chrome-beta',
    label: 'Google Chrome Beta',
    mac: ['Google Chrome Beta'],
    linuxNames: ['google-chrome-beta'],
    linuxPaths: ['/opt/google/chrome-beta/chrome'],
    win: [[WIN_ALL, 'Google\\Chrome Beta\\Application\\chrome.exe']]
  },
  {
    id: 'chrome-dev',
    label: 'Google Chrome Dev',
    mac: ['Google Chrome Dev'],
    linuxNames: ['google-chrome-unstable'],
    linuxPaths: ['/opt/google/chrome-unstable/chrome'],
    win: [[WIN_ALL, 'Google\\Chrome Dev\\Application\\chrome.exe']]
  },
  {
    id: 'chrome-canary',
    label: 'Google Chrome Canary',
    mac: ['Google Chrome Canary'],
    linuxNames: ['google-chrome-canary'],
    linuxPaths: ['/opt/google/chrome-canary/chrome'],
    win: [[['LOCALAPPDATA'], 'Google\\Chrome SxS\\Application\\chrome.exe']]
  },
  {
    id: 'chromium',
    label: 'Chromium',
    mac: ['Chromium'],
    linuxNames: ['chromium', 'chromium-browser'],
    linuxPaths: [
      '/snap/bin/chromium',
      '/usr/lib/chromium/chromium',
      '/usr/lib/chromium-browser/chromium-browser'
    ],
    win: [[['LOCALAPPDATA', 'PROGRAMFILES'], 'Chromium\\Application\\chrome.exe']]
  },
  {
    id: 'brave',
    label: 'Brave',
    mac: ['Brave Browser'],
    linuxNames: ['brave-browser', 'brave-browser-stable', 'brave'],
    linuxPaths: ['/opt/brave.com/brave/brave-browser', '/opt/brave.com/brave/brave'],
    win: [[WIN_ALL, 'BraveSoftware\\Brave-Browser\\Application\\brave.exe']]
  },
  {
    id: 'brave-beta',
    label: 'Brave Beta',
    mac: ['Brave Browser Beta'],
    linuxNames: ['brave-browser-beta'],
    linuxPaths: ['/opt/brave.com/brave-beta/brave-browser-beta', '/opt/brave.com/brave-beta/brave'],
    win: [[WIN_ALL, 'BraveSoftware\\Brave-Browser-Beta\\Application\\brave.exe']]
  },
  {
    id: 'brave-nightly',
    label: 'Brave Nightly',
    mac: ['Brave Browser Nightly'],
    linuxNames: ['brave-browser-nightly'],
    linuxPaths: [
      '/opt/brave.com/brave-nightly/brave-browser-nightly',
      '/opt/brave.com/brave-nightly/brave'
    ],
    win: [[WIN_ALL, 'BraveSoftware\\Brave-Browser-Nightly\\Application\\brave.exe']]
  },
  {
    id: 'edge',
    label: 'Microsoft Edge',
    mac: ['Microsoft Edge'],
    linuxNames: ['microsoft-edge', 'microsoft-edge-stable'],
    linuxPaths: ['/opt/microsoft/msedge/msedge'],
    win: [[WIN_ALL, 'Microsoft\\Edge\\Application\\msedge.exe']]
  },
  {
    id: 'edge-beta',
    label: 'Microsoft Edge Beta',
    mac: ['Microsoft Edge Beta'],
    linuxNames: ['microsoft-edge-beta'],
    linuxPaths: ['/opt/microsoft/msedge-beta/msedge'],
    win: [[WIN_ALL, 'Microsoft\\Edge Beta\\Application\\msedge.exe']]
  },
  {
    id: 'edge-dev',
    label: 'Microsoft Edge Dev',
    mac: ['Microsoft Edge Dev'],
    linuxNames: ['microsoft-edge-dev'],
    linuxPaths: ['/opt/microsoft/msedge-dev/msedge'],
    win: [[WIN_ALL, 'Microsoft\\Edge Dev\\Application\\msedge.exe']]
  },
  {
    id: 'vivaldi',
    label: 'Vivaldi',
    mac: ['Vivaldi'],
    linuxNames: ['vivaldi', 'vivaldi-stable'],
    linuxPaths: ['/opt/vivaldi/vivaldi'],
    win: [[['LOCALAPPDATA', 'PROGRAMFILES'], 'Vivaldi\\Application\\vivaldi.exe']]
  },
  {
    id: 'opera',
    label: 'Opera',
    mac: ['Opera'],
    linuxNames: ['opera'],
    linuxPaths: ['/usr/lib/x86_64-linux-gnu/opera/opera', '/snap/bin/opera'],
    win: [[['LOCALAPPDATA'], 'Programs\\Opera\\opera.exe']]
  },
  {
    // Arc ships for macOS and (as a Store app with no fixed path) Windows only.
    id: 'arc',
    label: 'Arc',
    mac: ['Arc'],
    linuxNames: [],
    linuxPaths: [],
    win: []
  }
];

/**
 * Valid SVG_BBOX_BROWSER ids, in system-detection order.
 * @type {string[]}
 */
const BROWSER_IDS = BROWSER_TABLE.map((entry) => entry.id);

/**
 * Playwright Chromium layouts inside a chromium-<revision> directory.
 * UNVERIFIED: no Playwright Chromium is installed on the machine this was
 * written on; the layouts follow Playwright's published archive names.
 * @type {Record<'darwin'|'linux'|'win32', string[][]>}
 */
const PLAYWRIGHT_INNER_PATHS = {
  darwin: [
    ['chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium'],
    [
      'chrome-mac-arm64',
      'Google Chrome for Testing.app',
      'Contents',
      'MacOS',
      'Google Chrome for Testing'
    ],
    [
      'chrome-mac-x64',
      'Google Chrome for Testing.app',
      'Contents',
      'MacOS',
      'Google Chrome for Testing'
    ]
  ],
  linux: [
    ['chrome-linux', 'chrome'],
    ['chrome-linux64', 'chrome']
  ],
  win32: [
    ['chrome-win', 'chrome.exe'],
    ['chrome-win64', 'chrome.exe']
  ]
};

/**
 * Fill in defaults for injectable detection options.
 * @param {DetectOptions} [options]
 * @returns {{platform: string, home: string, env: Record<string, string|undefined>, bundled: () => (string|null), resolve: (p: string) => (string|null)}}
 */
function normalizeDetectOptions(options = {}) {
  return {
    platform: options.platform || process.platform,
    home: options.home !== undefined ? options.home : os.homedir(),
    env: options.env || process.env,
    bundled: options.bundled || getPuppeteerBrowserPath,
    resolve: options.resolveExecutable || resolveExecutablePath
  };
}

/**
 * Path join for the target platform (Windows paths keep backslashes on any host).
 * @param {string} platform
 * @returns {(...parts: string[]) => string}
 */
function joinFor(platform) {
  return platform === 'win32' ? path.win32.join : path.posix.join;
}

/**
 * Candidate executable paths of one table entry on one platform.
 * @param {BrowserTableEntry} entry
 * @param {string} platform
 * @param {string} home
 * @param {Record<string, string|undefined>} env
 * @returns {string[]}
 */
function candidatePaths(entry, platform, home, env) {
  /** @type {string[]} */
  const out = [];
  if (platform === 'darwin') {
    const dirs = ['/Applications'];
    if (home) dirs.push(path.posix.join(home, 'Applications'));
    for (const dir of dirs) {
      for (const app of entry.mac) {
        out.push(path.posix.join(dir, `${app}.app`, 'Contents', 'MacOS', app));
      }
    }
    return out;
  }
  if (platform === 'win32') {
    for (const [baseVars, rel] of entry.win) {
      for (const name of baseVars) {
        const base = env[name];
        if (base) out.push(path.win32.join(base, rel));
      }
    }
    return out;
  }
  // Linux and the BSDs: look the names up on PATH like `which` would, then /opt.
  const dirs = (env.PATH || DEFAULT_UNIX_PATH).split(':').filter(Boolean);
  for (const name of entry.linuxNames) {
    for (const dir of dirs) {
      out.push(path.posix.join(dir, name));
    }
  }
  out.push(...entry.linuxPaths);
  return out;
}

/**
 * Candidate paths of every known browser for a platform, in detection order.
 * @param {DetectOptions} [options] - platform, home and env are used
 * @returns {BrowserCandidate[]}
 */
function getBrowserCandidates(options = {}) {
  const { platform, home, env } = normalizeDetectOptions(options);
  return BROWSER_TABLE.map((entry) => ({
    id: entry.id,
    label: entry.label,
    paths: candidatePaths(entry, platform, home, env)
  }));
}

/**
 * Every installed path of a candidate list, original (unresolved) spelling.
 * @param {string[]} paths
 * @param {(p: string) => (string|null)} resolve
 * @returns {string[]}
 */
function installedPaths(paths, resolve) {
  return paths.filter((p) => resolve(p) !== null);
}

/**
 * Find the newest Playwright-cached Chromium.
 * Cache root: PLAYWRIGHT_BROWSERS_PATH, else ~/Library/Caches/ms-playwright
 * (macOS), %LOCALAPPDATA%\ms-playwright (Windows), $XDG_CACHE_HOME or
 * ~/.cache/ms-playwright (Linux).
 * @param {DetectOptions} [options]
 * @returns {string|null}
 */
function findPlaywrightChromium(options = {}) {
  const { platform, home, env, resolve } = normalizeDetectOptions(options);
  const join = joinFor(platform);
  let root = env.PLAYWRIGHT_BROWSERS_PATH;
  // '0' means "inside node_modules", which has no fixed location to scan.
  if (!root || root === '0') {
    if (platform === 'darwin') {
      root = home ? join(home, 'Library', 'Caches', 'ms-playwright') : '';
    } else if (platform === 'win32') {
      root = env.LOCALAPPDATA ? join(env.LOCALAPPDATA, 'ms-playwright') : '';
    } else {
      const cacheHome = env.XDG_CACHE_HOME || (home ? join(home, '.cache') : '');
      root = cacheHome ? join(cacheHome, 'ms-playwright') : '';
    }
  }
  if (!root) return null;

  /** @type {string[]} */
  let revisions;
  try {
    revisions = fs
      .readdirSync(root)
      .filter((name) => /^chromium-\d+$/.test(name))
      .sort((a, b) => Number(b.slice(9)) - Number(a.slice(9)));
  } catch {
    return null;
  }

  const layoutKey = platform === 'darwin' || platform === 'win32' ? platform : 'linux';
  for (const revision of revisions) {
    for (const parts of PLAYWRIGHT_INNER_PATHS[layoutKey]) {
      const candidate = join(root, revision, ...parts);
      if (resolve(candidate) !== null) return candidate;
    }
  }
  return null;
}

/**
 * Whether a path is absolute on the target platform.
 * @param {string} p
 * @param {string} platform
 * @returns {boolean}
 */
function isAbsoluteFor(p, platform) {
  return platform === 'win32' ? path.win32.isAbsolute(p) : path.posix.isAbsolute(p);
}

/**
 * Describe an explicit path, naming the table browser it belongs to if any.
 * @param {string} browserPath
 * @param {string} envVar
 * @param {BrowserCandidate[]} candidates
 * @returns {BrowserInfo}
 */
function describeExplicitPath(browserPath, envVar, candidates) {
  const match = candidates.find((c) => c.paths.includes(browserPath));
  return {
    path: browserPath,
    source: 'user-specified',
    id: match ? match.id : 'custom',
    label: match ? match.label : 'Custom browser',
    envVar
  };
}

/** @returns {BrowserInfo} */
function bundledInfo(/** @type {string} */ browserPath) {
  return {
    path: browserPath,
    source: 'puppeteer',
    id: 'puppeteer',
    label: 'Chrome for Testing (Puppeteer)'
  };
}

/** @returns {BrowserInfo} */
function playwrightInfo(/** @type {string} */ browserPath) {
  return {
    path: browserPath,
    source: 'playwright',
    id: 'playwright-chromium',
    label: 'Chromium (Playwright cache)'
  };
}

/**
 * Explicit-path lookup over a list of variables (first set and existing wins).
 * WHY reject relative paths: they resolve against whatever directory the CLI
 * happens to run in, so the same setting picks different (or no) browsers
 * from different folders. A missing absolute path only warns, so a stale
 * setting does not block a machine that has another browser.
 * @param {string[]} names - Variables to check, in order
 * @param {ReturnType<typeof normalizeDetectOptions>} ctx
 * @param {BrowserCandidate[]} candidates
 * @param {boolean} rejectRelative - Throw on a relative path (true) or warn
 *   and skip it (false). WHY false for CHROME_PATH/CHROME_BIN: svg-bbox does
 *   not own these generic variables; another tool's CHROME_BIN=chromium must
 *   not break every svg-bbox launch.
 * @returns {BrowserInfo|null}
 * @throws {Error} On a relative path when rejectRelative is true
 */
function findExplicitPath(names, ctx, candidates, rejectRelative) {
  for (const name of names) {
    const value = ctx.env[name];
    if (!value) continue;
    if (!isAbsoluteFor(value, ctx.platform)) {
      const message = `${name} must be an absolute path to a browser executable, got relative path "${value}".`;
      if (rejectRelative) {
        throw new Error(message);
      }
      console.warn(`\x1b[33m[svg-bbox]\x1b[0m Warning: ${message} Ignoring it.`);
      continue;
    }
    const validation = validateBrowserPath(value);
    if (validation.valid) {
      return describeExplicitPath(value, name, candidates);
    }
    console.warn(`\x1b[33m[svg-bbox]\x1b[0m Warning: ${name}: ${validation.error}`);
  }
  return null;
}

/**
 * Valid explicit paths from a list of variables, without throwing or warning.
 * @param {string[]} names
 * @param {ReturnType<typeof normalizeDetectOptions>} ctx
 * @param {BrowserCandidate[]} candidates
 * @returns {BrowserInfo[]}
 */
function listExplicitPaths(names, ctx, candidates) {
  /** @type {BrowserInfo[]} */
  const out = [];
  for (const name of names) {
    const value = ctx.env[name];
    if (value && isAbsoluteFor(value, ctx.platform) && validateBrowserPath(value).valid) {
      out.push(describeExplicitPath(value, name, candidates));
    }
  }
  return out;
}

/**
 * List every installed browser svg-bbox can use, in findBrowser() precedence
 * order: SVG_BBOX_BROWSER_PATH / PUPPETEER_EXECUTABLE_PATH, Puppeteer's
 * bundled browser, CHROME_PATH / CHROME_BIN, system browsers in table order
 * (every installed copy), then the newest Playwright Chromium.
 * Unlike findBrowser() it never throws and never warns: an invalid explicit
 * path or SVG_BBOX_BROWSER value is simply not listed.
 * @param {DetectOptions} [options] - Injectable platform, home, env (tests)
 * @returns {BrowserInfo[]}
 */
function listBrowsers(options = {}) {
  const ctx = normalizeDetectOptions(options);
  const candidates = getBrowserCandidates(ctx);
  /** @type {BrowserInfo[]} */
  const found = [...listExplicitPaths(PRIMARY_PATH_ENV_VARS, ctx, candidates)];

  const bundled = ctx.bundled();
  if (bundled) found.push(bundledInfo(bundled));

  found.push(...listExplicitPaths(SECONDARY_PATH_ENV_VARS, ctx, candidates));

  for (const candidate of candidates) {
    for (const p of installedPaths(candidate.paths, ctx.resolve)) {
      found.push({ path: p, source: 'system', id: candidate.id, label: candidate.label });
    }
  }

  const playwright = findPlaywrightChromium(ctx);
  if (playwright) found.push(playwrightInfo(playwright));

  // The same executable can be reached twice (e.g. CHROME_BIN pointing at a
  // table path, or PATH listing a directory twice): keep the first sighting.
  const seen = new Set();
  return found.filter((b) => {
    if (seen.has(b.path)) return false;
    seen.add(b.path);
    return true;
  });
}

/**
 * Find the browser svg-bbox will use.
 * PRECEDENCE:
 * 1. SVG_BBOX_BROWSER_PATH, PUPPETEER_EXECUTABLE_PATH (first that is set and
 *    exists; a relative path throws, a missing absolute path warns and falls
 *    through)
 * 2. SVG_BBOX_BROWSER=<id> (unknown or not installed throws, listing the ids)
 * 3. Puppeteer's bundled browser
 * 4. CHROME_PATH, CHROME_BIN (same rules as step 1)
 * 5. System browsers in BROWSER_TABLE order
 * 6. The newest Playwright-cached Chromium
 *
 * WHY CHROME_PATH/CHROME_BIN rank below the bundled browser (parent decision,
 * overriding TRDD-63912HMN's order): CI runners export CHROME_BIN for their
 * own tools, and letting it outrank Puppeteer's pinned Chrome would silently
 * change the renderer of a pixel-accurate tool.
 *
 * WHY no memoization: the result depends on env vars and installs that can
 * change between calls (tests, long-running pools); detection is a few stats.
 *
 * @param {DetectOptions} [options] - Injectable platform, home, env (tests)
 * @returns {BrowserInfo|null} - Browser info or null
 * @throws {Error} On a relative explicit path or an invalid SVG_BBOX_BROWSER
 */
function findBrowser(options = {}) {
  const ctx = normalizeDetectOptions(options);
  const candidates = getBrowserCandidates(ctx);

  // 1. svg-bbox's and Puppeteer's own path variables
  const primary = findExplicitPath(PRIMARY_PATH_ENV_VARS, ctx, candidates, true);
  if (primary) {
    return primary;
  }

  // 2. A browser picked by id
  const wanted = (ctx.env.SVG_BBOX_BROWSER || '').trim().toLowerCase();
  if (wanted) {
    const candidate = candidates.find((c) => c.id === wanted);
    if (!candidate) {
      throw new Error(
        `Unknown SVG_BBOX_BROWSER "${wanted}". Valid ids: ${BROWSER_IDS.join(', ')}.`
      );
    }
    const installed = installedPaths(candidate.paths, ctx.resolve);
    const first = installed[0];
    if (first === undefined) {
      const installedIds = candidates
        .filter((c) => installedPaths(c.paths, ctx.resolve).length > 0)
        .map((c) => c.id);
      throw new Error(
        `SVG_BBOX_BROWSER="${wanted}" (${candidate.label}) is not installed. ` +
          `Installed: ${installedIds.length > 0 ? installedIds.join(', ') : 'none'}. ` +
          `Valid ids: ${BROWSER_IDS.join(', ')}.`
      );
    }
    return { path: first, source: 'user-selected', id: candidate.id, label: candidate.label };
  }

  // 3. Puppeteer's bundled browser (the version Puppeteer is tested against)
  const bundled = ctx.bundled();
  if (bundled) {
    return bundledInfo(bundled);
  }

  // 4. Generic CHROME_PATH / CHROME_BIN (often set by CI images)
  const secondary = findExplicitPath(SECONDARY_PATH_ENV_VARS, ctx, candidates, false);
  if (secondary) {
    return secondary;
  }

  // 5. System browsers in table order
  for (const candidate of candidates) {
    const first = installedPaths(candidate.paths, ctx.resolve)[0];
    if (first !== undefined) {
      return { path: first, source: 'system', id: candidate.id, label: candidate.label };
    }
  }

  // 6. Playwright's Chromium cache
  const playwright = findPlaywrightChromium(ctx);
  if (playwright) {
    return playwrightInfo(playwright);
  }

  return null;
}

/**
 * Check if any supported browser is installed
 * @param {DetectOptions} [options] - Detection overrides (tests)
 * @returns {boolean} True if a Chromium-family browser is available
 */
function isBrowserInstalled(options = {}) {
  return findBrowser(options) !== null;
}

/**
 * Get the path to the browser executable
 * @param {DetectOptions} [options] - Detection overrides (tests)
 * @returns {string|null} - Path to browser or null if not installed
 */
function getBrowserPath(options = {}) {
  const browser = findBrowser(options);
  return browser ? browser.path : null;
}

/**
 * Read a browser's version.
 * macOS/Linux: the first line of '<path> --version' (execFileSync, not a
 * shell string, because browser paths contain spaces, e.g. "Brave Browser.app").
 * Windows: Chromium executables do not print --version (running one starts
 * the browser), so the version is read without launching anything: the
 * Application folder holds a sibling directory named after each installed
 * version (e.g. Application\120.0.6099.71\), and the highest one is returned.
 * @param {string} browserPath - Executable path
 * @param {number} [timeoutMs=5000] - Kill the process after this long
 * @param {string} [platform] - Platform (default: process.platform; tests)
 * @returns {string|null} Version text, or null when it cannot be read
 */
function getBrowserVersion(browserPath, timeoutMs = 5000, platform = process.platform) {
  if (platform === 'win32') {
    return readWindowsVersionFolder(browserPath);
  }
  try {
    const out = execFileSync(browserPath, ['--version'], {
      encoding: 'utf8',
      timeout: timeoutMs,
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true
    });
    const line = out.trim().split(/\r?\n/)[0];
    return line ? line.trim() : null;
  } catch {
    return null;
  }
}

/**
 * Highest dotted-version folder next to a Windows browser executable.
 * @param {string} browserPath
 * @returns {string|null}
 */
function readWindowsVersionFolder(browserPath) {
  /** @type {string[]} */
  let names;
  try {
    names = fs.readdirSync(path.dirname(browserPath));
  } catch {
    return null;
  }
  /** @param {string} v */
  const parts = (v) => v.split('.').map(Number);
  const versions = names
    .filter((name) => /^\d+(\.\d+){3}$/.test(name))
    .sort((a, b) => {
      const pa = parts(a);
      const pb = parts(b);
      for (let i = 0; i < 4; i++) {
        const diff = (pb[i] ?? 0) - (pa[i] ?? 0);
        if (diff !== 0) return diff;
      }
      return 0;
    });
  return versions[0] ?? null;
}

// ============================================================================
// Browser Download
// ============================================================================

/**
 * Check if we appear to be offline
 * WHY: Need synchronous offline check for downloadBrowser() retry logic
 * HOW: Use promisified DNS - node keeps event loop running until promise settles
 * @returns {boolean} True if offline
 */
function isOffline() {
  try {
    // Use promisified DNS - node waits for promise to settle before exiting
    // If DNS succeeds, exits with code 0. If fails (offline), .catch() calls exit(1)
    execSync(
      "node -e \"require('dns').promises.resolve('registry.npmjs.org').catch(() => process.exit(1))\"",
      {
        stdio: 'ignore',
        timeout: 5000
      }
    );
    return false;
  } catch {
    return true;
  }
}

/**
 * Async delay helper for retry logic
 * WHY: Cleaner than spawning external sleep commands for async callers
 * @param {number} ms - Milliseconds to delay
 * @returns {Promise<void>}
 */
function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Download Chrome browser for puppeteer with retry logic (async version)
 * Shows progress to user (unless in CI)
 * WHY: Uses async delay for non-blocking retry waits
 * @param {number} [retryCount=0] - Current retry count
 * @returns {Promise<boolean>} True if download succeeded
 */
async function downloadBrowser(retryCount = 0) {
  // Check if download is disabled
  if (isDownloadDisabled()) {
    console.log(
      '\x1b[33m[svg-bbox]\x1b[0m Browser auto-download disabled (SVG_BBOX_SKIP_BROWSER_DOWNLOAD=1)'
    );
    console.log('\x1b[33m[svg-bbox]\x1b[0m Please install Chrome/Chromium manually or run:');
    console.log('  npx puppeteer browsers install chrome');
    return false;
  }

  const isCI = process.env.CI === 'true' || process.env.CI === '1';

  // Check for offline status
  if (isOffline()) {
    console.error('\x1b[31m[svg-bbox]\x1b[0m Network appears to be offline.');
    console.error(
      '\x1b[33m[svg-bbox]\x1b[0m Please check your internet connection or install Chrome manually.'
    );
    return false;
  }

  if (!isCI && retryCount === 0) {
    console.log('\x1b[36m[svg-bbox]\x1b[0m Downloading Chrome browser (first-time setup)...');
    console.log('\x1b[2mThis only happens once and takes about 1-2 minutes.\x1b[0m\n');
  } else if (!isCI && retryCount > 0) {
    console.log(`\x1b[33m[svg-bbox]\x1b[0m Retry ${retryCount}/${MAX_DOWNLOAD_RETRIES}...`);
  }

  try {
    // Use puppeteer's built-in browser installer
    const puppeteerPath = require.resolve('puppeteer');
    const puppeteerDir = path.dirname(puppeteerPath);
    const installScript = path.join(puppeteerDir, 'install.mjs');

    // Check if install script exists (puppeteer v19+)
    if (fs.existsSync(installScript)) {
      execSync(`node "${installScript}"`, {
        stdio: isCI ? 'ignore' : 'inherit',
        env: { ...process.env, PUPPETEER_SKIP_DOWNLOAD: '' },
        timeout: 300000 // 5 minute timeout
      });
    } else {
      // Fallback: use npx to install browser
      execSync('npx puppeteer browsers install chrome', {
        stdio: isCI ? 'ignore' : 'inherit',
        timeout: 300000 // 5 minute timeout
      });
    }

    if (!isCI) {
      console.log('\n\x1b[32m[svg-bbox]\x1b[0m Chrome installed successfully!\n');
    }
    return true;
  } catch (err) {
    const error = /** @type {Error} */ (err);

    // Retry on failure
    if (retryCount < MAX_DOWNLOAD_RETRIES) {
      if (!isCI) {
        console.warn(`\x1b[33m[svg-bbox]\x1b[0m Download failed: ${error.message}`);
        console.warn(`\x1b[33m[svg-bbox]\x1b[0m Retrying in ${RETRY_DELAY_MS / 1000}s...`);
      }

      // Async delay for retry - non-blocking and cross-platform
      // WHY: Cleaner than spawning external processes (sleep/ping) for delay
      await delay(RETRY_DELAY_MS);

      return await downloadBrowser(retryCount + 1);
    }

    console.error('\x1b[31m[svg-bbox]\x1b[0m Failed to download Chrome:', error.message);
    console.error('\x1b[33m[svg-bbox]\x1b[0m Manual installation options:');
    console.error('  npx puppeteer browsers install chrome');
    console.error('  sudo apt install chromium-browser  # Debian/Ubuntu');
    console.error('  brew install --cask chromium       # macOS');
    console.error('  pkg install chromium               # FreeBSD');
    console.error('');
    console.error(
      '\x1b[33m[svg-bbox]\x1b[0m Or set SVG_BBOX_BROWSER_PATH to your browser executable.'
    );
    return false;
  }
}

/**
 * Download Chrome browser for puppeteer with retry logic (sync version)
 * Shows progress to user (unless in CI)
 * WHY: Blocking version needed for CLI startup via ensureBrowserSync
 * @param {number} [retryCount=0] - Current retry count
 * @returns {boolean} True if download succeeded
 */
function downloadBrowserSync(retryCount = 0) {
  // Check if download is disabled
  if (isDownloadDisabled()) {
    console.log(
      '\x1b[33m[svg-bbox]\x1b[0m Browser auto-download disabled (SVG_BBOX_SKIP_BROWSER_DOWNLOAD=1)'
    );
    console.log('\x1b[33m[svg-bbox]\x1b[0m Please install Chrome/Chromium manually or run:');
    console.log('  npx puppeteer browsers install chrome');
    return false;
  }

  const isCI = process.env.CI === 'true' || process.env.CI === '1';

  // Check for offline status
  if (isOffline()) {
    console.error('\x1b[31m[svg-bbox]\x1b[0m Network appears to be offline.');
    console.error(
      '\x1b[33m[svg-bbox]\x1b[0m Please check your internet connection or install Chrome manually.'
    );
    return false;
  }

  if (!isCI && retryCount === 0) {
    console.log('\x1b[36m[svg-bbox]\x1b[0m Downloading Chrome browser (first-time setup)...');
    console.log('\x1b[2mThis only happens once and takes about 1-2 minutes.\x1b[0m\n');
  } else if (!isCI && retryCount > 0) {
    console.log(`\x1b[33m[svg-bbox]\x1b[0m Retry ${retryCount}/${MAX_DOWNLOAD_RETRIES}...`);
  }

  try {
    // Use puppeteer's built-in browser installer
    const puppeteerPath = require.resolve('puppeteer');
    const puppeteerDir = path.dirname(puppeteerPath);
    const installScript = path.join(puppeteerDir, 'install.mjs');

    // Check if install script exists (puppeteer v19+)
    if (fs.existsSync(installScript)) {
      execSync(`node "${installScript}"`, {
        stdio: isCI ? 'ignore' : 'inherit',
        env: { ...process.env, PUPPETEER_SKIP_DOWNLOAD: '' },
        timeout: 300000 // 5 minute timeout
      });
    } else {
      // Fallback: use npx to install browser
      execSync('npx puppeteer browsers install chrome', {
        stdio: isCI ? 'ignore' : 'inherit',
        timeout: 300000 // 5 minute timeout
      });
    }

    if (!isCI) {
      console.log('\n\x1b[32m[svg-bbox]\x1b[0m Chrome installed successfully!\n');
    }
    return true;
  } catch (err) {
    const error = /** @type {Error} */ (err);

    // Retry on failure
    if (retryCount < MAX_DOWNLOAD_RETRIES) {
      if (!isCI) {
        console.warn(`\x1b[33m[svg-bbox]\x1b[0m Download failed: ${error.message}`);
        console.warn(`\x1b[33m[svg-bbox]\x1b[0m Retrying in ${RETRY_DELAY_MS / 1000}s...`);
      }

      // Synchronous delay for retry using platform-appropriate sleep command
      // WHY: setTimeout is non-blocking - node process exits immediately before callback fires
      // HOW: Use actual blocking sleep commands that wait the full duration
      if (process.platform === 'win32') {
        // Windows: Use ping localhost as sleep alternative (1 ping per second + 1)
        execSync(`ping -n ${Math.ceil(RETRY_DELAY_MS / 1000) + 1} 127.0.0.1 > nul`, {
          stdio: 'ignore'
        });
      } else {
        // Unix/macOS/Linux: Use sleep command with fractional seconds
        execSync(`sleep ${RETRY_DELAY_MS / 1000}`, { stdio: 'ignore' });
      }

      return downloadBrowserSync(retryCount + 1);
    }

    console.error('\x1b[31m[svg-bbox]\x1b[0m Failed to download Chrome:', error.message);
    console.error('\x1b[33m[svg-bbox]\x1b[0m Manual installation options:');
    console.error('  npx puppeteer browsers install chrome');
    console.error('  sudo apt install chromium-browser  # Debian/Ubuntu');
    console.error('  brew install --cask chromium       # macOS');
    console.error('  pkg install chromium               # FreeBSD');
    console.error('');
    console.error(
      '\x1b[33m[svg-bbox]\x1b[0m Or set SVG_BBOX_BROWSER_PATH to your browser executable.'
    );
    return false;
  }
}

// ============================================================================
// Main Functions
// ============================================================================

/**
 * @typedef {DetectOptions & {download?: () => (Promise<boolean>|boolean)}} EnsureOptions
 */

/**
 * Ensure browser is available, download if needed
 * WHY the download only runs when findBrowser() returns null: any installed
 * Chromium-family browser is enough, and downloading Chrome next to an
 * installed Brave/Edge/... wastes ~150 MB. An invalid selection (relative
 * path, unknown SVG_BBOX_BROWSER id) throws before any download.
 * @param {EnsureOptions} [options] - Detection overrides plus a download stub (tests)
 * @returns {Promise<boolean>} True if browser is ready
 */
async function ensureBrowser(options = {}) {
  if (findBrowser(options) !== null) {
    return true;
  }
  const download = options.download || downloadBrowser;
  return download();
}

/**
 * Synchronous version for CLI startup
 * WHY: CLI tools need blocking behavior to ensure browser is ready before proceeding
 * @param {DetectOptions & {download?: () => boolean}} [options] - Detection overrides plus a download stub (tests)
 * @returns {boolean} True if browser is ready
 */
function ensureBrowserSync(options = {}) {
  if (findBrowser(options) !== null) {
    return true;
  }
  const download = options.download || downloadBrowserSync;
  return download();
}

/**
 * Get browser status information
 * @param {DetectOptions} [options] - Detection overrides (tests)
 * @returns {{installed: boolean, path: string|null, source: string|null, id: string|null, label: string|null, downloadDisabled: boolean}}
 */
function getBrowserStatus(options = {}) {
  const browser = findBrowser(options);
  return {
    installed: browser !== null,
    path: browser?.path || null,
    source: browser?.source || null,
    id: browser?.id || null,
    label: browser?.label || null,
    downloadDisabled: isDownloadDisabled(options.env)
  };
}

module.exports = {
  // Main functions
  ensureBrowser,
  ensureBrowserSync,

  // Detection functions
  isBrowserInstalled,
  getBrowserPath,
  findBrowser,
  listBrowsers,
  getBrowserCandidates,
  findSystemChrome,
  findSystemChromium,
  getPuppeteerBrowserPath,
  findPlaywrightChromium,
  getBrowserVersion,

  // Validation functions
  validateBrowserPath,
  resolveExecutablePath,

  // Status functions
  getBrowserStatus,
  isDownloadDisabled,
  getUserSpecifiedBrowserPath,

  // Download function
  downloadBrowser,

  // Utility functions
  isOffline,

  // Path constants (for testing)
  CHROME_PATHS,
  CHROMIUM_PATHS,
  BROWSER_IDS,
  EXPLICIT_PATH_ENV_VARS,

  // Configuration constants
  MAX_DOWNLOAD_RETRIES,
  RETRY_DELAY_MS
};
