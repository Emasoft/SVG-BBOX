/**
 * browser-utils.cjs
 *
 * Utilities for opening files in a Chromium-family browser ONLY.
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 * WHY CHROMIUM-FAMILY ONLY?
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 * Other browsers have poor SVG support and produce incorrect results.
 *
 * This library uses headless Chrome via Puppeteer for SVG measurement.
 * Visual verification MUST use the same browser engine to match results.
 *
 * WHY the browser comes from lib/ensure-browser.cjs findBrowser()
 * (TRDD-60I023AM): the preview must open the same browser the measurement
 * uses, and that finder knows every Chromium-family browser (Chrome,
 * Chromium, Brave, Edge, Vivaldi, Opera, Arc) plus the SVG_BBOX_BROWSER*
 * selection variables. The old private list knew only Chrome and Chromium,
 * so a Mac with only Brave got "Chrome/Chromium not found".
 */

const { spawn } = require('child_process');
const { findBrowser } = require('./lib/ensure-browser.cjs');

/**
 * @typedef {{path: string, label: string}} DetectedBrowser
 */

/**
 * @typedef {Object} BrowserUtilsOptions
 * @property {() => (DetectedBrowser|null)} [findBrowser] - Browser finder (default: lib/ensure-browser.cjs findBrowser)
 * @property {(command: string, args: string[], options: import('child_process').SpawnOptions) => import('child_process').ChildProcess} [spawn] - Process spawner (tests)
 * @property {string} [platform] - Platform (default: process.platform)
 * @property {Record<string, string|undefined>} [env] - Environment (default: process.env)
 */

/**
 * Detect the Chromium-family browser svg-bbox uses
 * @param {BrowserUtilsOptions} [options] - Injectable finder (tests)
 * @returns {Promise<{found: boolean, path: string|null, name: string|null}>}
 * @throws {Error} When the finder rejects an invalid SVG_BBOX_BROWSER* value
 */
async function detectChrome(options = {}) {
  const find = options.findBrowser || findBrowser;
  const browser = find();
  if (!browser) {
    return { found: false, path: null, name: null };
  }
  return { found: true, path: browser.path, name: browser.label };
}

/**
 * The .app bundle that contains a macOS executable path, or null.
 * WHY: `open -a <bundle>` hands the file to an already-running instance and
 * returns at once, which running the inner executable does not always do.
 * @param {string} executablePath
 * @returns {string|null}
 */
function macAppBundle(executablePath) {
  const marker = '.app/';
  const index = executablePath.indexOf(marker);
  return index === -1 ? null : executablePath.slice(0, index + marker.length - 1);
}

/**
 * Start a process; optionally wait for it to exit.
 * WHY detached + unref: the old execFile() waited for the browser to exit, so
 * on Linux and Windows the CLI hung until the user closed the browser.
 * WHY waitForExit for macOS `open`: `open` exits at once, and a non-zero exit
 * (e.g. the app cannot be launched) is its only failure signal.
 * @param {NonNullable<BrowserUtilsOptions['spawn']>} spawnFn
 * @param {string} command
 * @param {string[]} args
 * @param {boolean} waitForExit - Resolve on exit code 0 instead of on start
 * @returns {Promise<void>}
 */
function startDetached(spawnFn, command, args, waitForExit) {
  return new Promise((resolve, reject) => {
    /** @type {import('child_process').ChildProcess} */
    let child;
    try {
      child = spawnFn(command, args, { detached: true, stdio: 'ignore' });
    } catch (error) {
      reject(error);
      return;
    }
    child.once('error', reject);
    if (waitForExit) {
      child.once('exit', (code) => {
        if (code === 0) resolve();
        else reject(new Error(`${command} exited with code ${code}`));
      });
      return;
    }
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

/**
 * Open a file in the detected Chromium-family browser
 * @param {string} filePath - Absolute path to file to open
 * @param {BrowserUtilsOptions} [options] - Injectable finder, spawn, platform (tests)
 * @returns {Promise<{success: boolean, error: string|null}>}
 */
async function openInChrome(filePath, options = {}) {
  // VALIDATION: Check for null/undefined/empty filePath parameter
  // WHY: Prevents undefined behavior when spawning browser with invalid path
  if (!filePath || typeof filePath !== 'string') {
    return {
      success: false,
      error: 'Invalid file path: path must be a non-empty string'
    };
  }

  // VALIDATION: Check for path traversal attempts and special characters
  // WHY: Prevents command injection via malicious file paths
  if (filePath.includes('\0') || filePath.includes('\n') || filePath.includes('\r')) {
    return {
      success: false,
      error: 'Invalid file path: path contains forbidden characters'
    };
  }

  // WHY SVG_BBOX_NO_OPEN: tests/helpers/global-setup.js sets it so test runs
  // never open browser windows on the desktop. Before TRDD-60I023AM preview
  // opening failed silently on machines without Google Chrome, which hid the
  // CLI calls in tests that do not pass --headless/--no-html.
  const env = options.env || process.env;
  if (env.SVG_BBOX_NO_OPEN === '1') {
    return { success: false, error: 'Opening a browser is disabled (SVG_BBOX_NO_OPEN=1)' };
  }

  /** @type {{found: boolean, path: string|null, name: string|null}} */
  let detection;
  try {
    detection = await detectChrome(options);
  } catch (error) {
    // WHY: findBrowser() throws on an invalid SVG_BBOX_BROWSER(_PATH); callers
    // expect a result object, never an exception.
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { success: false, error: errorMessage };
  }

  if (!detection.found) {
    const installMsg = getInstallInstructions();
    return {
      success: false,
      error: `Chrome/Chromium not found.\n\n${installMsg}`
    };
  }

  const platform = options.platform || process.platform;
  const spawnFn = options.spawn || spawn;

  // At this point detection.found is true, so path and name are guaranteed non-null
  const browserPath = /** @type {string} */ (detection.path);
  const browserName = /** @type {string} */ (detection.name);

  const bundle = platform === 'darwin' ? macAppBundle(browserPath) : null;
  // WHY no `cmd /c start` on Windows any more: the executable is now an
  // absolute path, and spawning it directly keeps cmd.exe from parsing the
  // file path (metacharacters such as & or ^).
  const command = bundle ? 'open' : browserPath;
  const args = bundle ? ['-a', bundle, filePath] : [filePath];

  try {
    await startDetached(spawnFn, command, args, bundle !== null);
    return { success: true, error: null };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return {
      success: false,
      error: `Failed to open ${browserName}: ${errorMessage}`
    };
  }
}

/**
 * Get platform-specific installation instructions for Chrome
 * @returns {string}
 */
function getInstallInstructions() {
  const platform = process.platform;

  if (platform === 'darwin') {
    return `Please install Google Chrome or Chromium:

macOS:
  • Download from: https://www.google.com/chrome/
  • Or install via Homebrew:
    brew install --cask google-chrome
    brew install --cask chromium

CRITICAL: Other browsers have poor SVG support.
ONLY Chrome/Chromium browsers are acceptable for SVG work.`;
  } else if (platform === 'win32') {
    return `Please install Google Chrome or Chromium:

Windows:
  • Download from: https://www.google.com/chrome/
  • Or install via Chocolatey:
    choco install googlechrome
    choco install chromium

CRITICAL: Other browsers have poor SVG support.
ONLY Chrome/Chromium browsers are acceptable.`;
  } else {
    return `Please install Google Chrome or Chromium:

Linux:
  • Debian/Ubuntu:
    sudo apt install google-chrome-stable
    sudo apt install chromium-browser

  • Fedora/RHEL:
    sudo dnf install google-chrome-stable
    sudo dnf install chromium

  • Arch:
    sudo pacman -S google-chrome
    sudo pacman -S chromium

CRITICAL: Other browsers have poor SVG support.
ONLY Chrome/Chromium browsers are acceptable.`;
  }
}

module.exports = {
  detectChrome,
  openInChrome,
  getInstallInstructions
};
