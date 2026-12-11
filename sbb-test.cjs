#!/usr/bin/env node
/**
 * sbb-test.cjs
 *
 * Usage:
 *    node sbb-test.cjs path/to/file.svg
 *
 * What it does:
 *  - launches Chrome/Chromium via Puppeteer (headless).
 *  - falls back to the other installed Chromium-family browsers (lib/ensure-browser.cjs).
 *  - creates an empty HTML page and injects ONLY the SVG.
 *  - loads SvgVisualBBox.js into the page.
 *  - runs all exported functions:
 *      - getSvgElementVisualBBoxTwoPassAggressive
 *      - getSvgElementsUnionVisualBBox
 *      - getSvgElementVisibleAndFullBBoxes
 *      - getSvgRootViewBoxExpansionForFullDrawing
 *  - writes:
 *      - <svgbasename>-bbox-results.json  (data)
 *      - <svgbasename>-bbox-errors.log    (errors & diagnostics)
 *
 * Works on Linux and macOS (and should work on Windows as well).
 */

const fs = require('fs');
const path = require('path');
// NOTE: puppeteer is loaded lazily inside launchBrowserWithFallback()
// to allow --help and --version to work even when Chrome binaries are not installed
const { getVersion } = require('./version.cjs');

// SECURITY: Import security utilities
const {
  validateFilePath,
  validateOutputPath,
  readSVGFileSafe,
  sanitizeSVGContent,
  writeFileSafe,
  ValidationError
} = require('./lib/security-utils.cjs');

const { runCLI, printSuccess, printInfo, printBanner } = require('./lib/cli-utils.cjs');
const helpFormatter = require('./lib/help-formatter.cjs');

// FBF.SVG (Frame-By-Frame SVG, https://github.com/Emasoft/svg2fbf) helper.
// Used by --fbf-frame N to pin PROSKENION to a specific frame BEFORE the
// SVG is injected into the test page, so the library's bbox/union/expansion
// functions are exercised against that single frame instead of the union
// of all PROSKENION targets the SMIL timeline would visit.
const { extractFbfFrame } = require('./lib/fbf.cjs');

// Centralized timeout configuration
const { BROWSER_TIMEOUT_MS, PROTOCOL_TIMEOUT_MS } = require('./config/timeouts.cjs');
// WHY launchOrConnect/safeShutdown: see lib/puppeteer-utils.cjs.
const {
  launchOrConnect,
  safeShutdown,
  reapBrowserGroupOnExit
} = require('./lib/puppeteer-utils.cjs');
const { consumeBackendFlags, resolveBackend, typedFlags } = require('./lib/browser-backend.cjs');
// WHY the one finder: launch fallbacks walk the same browser list as every
// other svg-bbox tool (TRDD-60I023AM).
const { findBrowser, listBrowsers } = require('./lib/ensure-browser.cjs');

// ========================= JSDoc Type Definitions =========================

/**
 * @typedef {Object} BBoxResultSummary
 * @property {string|null} [rootSvgId] - ID of the root SVG element
 * @property {string} [note] - Optional note about the test execution
 */

/**
 * @typedef {Object} RandomElementInfo
 * @property {string} tagName - Tag name of the random element
 * @property {string|null} id - ID of the element or null
 * @property {number} index - Index in the candidates array
 */

/**
 * @typedef {Object} BBoxTestResults
 * @property {BBoxResultSummary} summary - Summary information
 * @property {Object|null} rootVisibleAndFull - Root element visible and full bboxes
 * @property {RandomElementInfo|null} randomElementInfo - Info about randomly selected element
 * @property {Object|null} randomVisibleAndFull - Random element visible and full bboxes
 * @property {Object|null} randomAggressive - Random element aggressive bbox
 * @property {Object|null} unionRootAndRandom - Union of root and random element
 * @property {Object|null} unionAll - Union of all drawable elements
 * @property {Object|null} viewBoxExpansion - ViewBox expansion result
 * @property {string[]} errors - Array of error messages
 */

/**
 * @typedef {{path: string, source?: string, id?: string, envVar?: string}} PickedBrowser
 */

/**
 * The user's explicit browser choice behind a findBrowser() pick, or null.
 * Sources per lib/ensure-browser.cjs: 'user-selected' = SVG_BBOX_BROWSER;
 * 'user-specified' + envVar = an explicit path variable.
 * @param {PickedBrowser} picked
 * @returns {string|null} e.g. 'SVG_BBOX_BROWSER=brave' or 'SVG_BBOX_BROWSER_PATH=/x'
 */
function describeUserChoice(picked) {
  if (picked.source === 'user-selected') {
    return `SVG_BBOX_BROWSER=${picked.id}`;
  }
  if (
    picked.source === 'user-specified' &&
    (picked.envVar === 'SVG_BBOX_BROWSER_PATH' || picked.envVar === 'PUPPETEER_EXECUTABLE_PATH')
  ) {
    return `${picked.envVar}=${picked.path}`;
  }
  return null;
}

/**
 * @typedef {Object} LaunchDeps
 * @property {(options: object) => Promise<any>} [launchOrConnect] - First attempt (default: lib/puppeteer-utils.cjs)
 * @property {() => (PickedBrowser|null)} [findBrowser] - The browser the first attempt used (default: lib/ensure-browser.cjs)
 * @property {() => Array<{path: string, label: string}>} [listBrowsers] - Every installed browser (default: lib/ensure-browser.cjs)
 * @property {(options: object) => Promise<any>} [launch] - Fallback launcher (default: puppeteer.launch)
 */

/**
 * Launch browser with fallback to the other installed Chromium-family browsers
 *
 * WHY the fallback walks listBrowsers() (TRDD-60I023AM): it used
 * chrome-launcher's getInstallations(), which finds Google Chrome only, so a
 * machine with only Brave/Edge/... had no fallback. The first attempt
 * (launchOrConnect) already uses findBrowser()'s pick; the fallback tries
 * every other browser that finder lists, in its precedence order.
 *
 * @param {string[]} errorLogMessages - Array to collect error messages
 * @param {LaunchDeps} [deps] - Injectable launch and finder functions (tests)
 * @returns {Promise<import('puppeteer').Browser>}
 */
async function launchBrowserWithFallback(errorLogMessages, deps = {}) {
  const firstAttempt = deps.launchOrConnect || launchOrConnect;
  const findFirst = deps.findBrowser || findBrowser;
  const listAll = deps.listBrowsers || listBrowsers;

  /** @type {string} */
  let firstError;
  try {
    // WHY launchOrConnect: in test mode connects to shared $SBB_BROWSER_WS;
    // in production launches the browser findBrowser() picks, --headless=new.
    const browser = await firstAttempt({
      // @ts-ignore - 'new' is valid for newer puppeteer versions
      headless: 'new', // new headless mode in recent Chrome versions
      protocolTimeout: PROTOCOL_TIMEOUT_MS
    });
    return browser;
  } catch (err) {
    firstError = /** @type {Error} */ (err).message;
    errorLogMessages.push(
      '[launch] Failed to launch the detected browser with Puppeteer: ' + firstError
    );
  }

  // WHY no fallback for a chosen backend: the fallback below launches with
  // Puppeteer, which would silently replace the backend the user asked for.
  const { backend, source } = resolveBackend();
  // "auto" may have resolved to Puppeteer, so it keeps the fallback.
  if (source === 'explicit' && backend !== 'puppeteer' && backend !== 'auto') {
    throw new Error(`The "${backend}" backend you chose failed to start: ${firstError}`);
  }
  // A typed --cdp-url is an explicit attach target even when SBB_BROWSER_WS made
  // the backend "legacy" (launchOrConnect attaches to it, TRDD-UD8U4WOC).
  if (typedFlags().cdpUrl) {
    throw new Error(`Could not attach to the browser at --cdp-url: ${firstError}`);
  }

  // Fallback: every other browser the finder lists.
  // WHY no try/catch: findFirst() throws on an invalid SVG_BBOX_BROWSER*
  // choice (relative path, unknown id). That is the user's error to see; a
  // fallback to some other browser would silently ignore their choice.
  const first = findFirst();

  // WHY no fallback for a browser the USER chose (SVG_BBOX_BROWSER_PATH,
  // PUPPETEER_EXECUTABLE_PATH or SVG_BBOX_BROWSER): measuring with a different
  // browser than the one asked for would silently change the results.
  // CHROME_PATH/CHROME_BIN are often set by CI images, not by the user, so
  // they keep the fallback like any auto-detected pick.
  const choice = first ? describeUserChoice(first) : null;
  if (choice) {
    throw new Error(`The browser you chose (${choice}) failed to launch: ${firstError}`);
  }

  const triedPath = first ? first.path : null;
  const others = listAll().filter((b) => b.path !== triedPath);
  if (others.length === 0) {
    throw new Error('No other Chromium-family browser found; cannot launch browser.');
  }

  // Lazy load puppeteer so --help/--version work without browser binaries.
  // WHY reapBrowserGroupOnExit: this direct launch bypasses launchSecureBrowser,
  // which is where the reap lives; without it a lingering helper of this browser
  // keeps node alive after the output is written (TRDD-NMBE4SZ7).
  const launch =
    deps.launch ||
    (async (/** @type {object} */ options) => {
      // WHY .default: see lib/puppeteer-utils.cjs (ESM namespace is read-only; tests patch the instance).
      const browser = await require('puppeteer').default.launch(/** @type {any} */ (options));
      reapBrowserGroupOnExit(browser.process());
      return browser;
    });
  for (const candidate of others) {
    errorLogMessages.push(`[launch] Trying ${candidate.label} at: ${candidate.path}`);
    try {
      return await launch({
        // @ts-ignore - 'new' is valid for newer puppeteer versions
        headless: 'new',
        executablePath: candidate.path,
        // WHY protocolTimeout: see config/timeouts.cjs (PROTOCOL_TIMEOUT_MS).
        // Default 30s for CDP RPC calls is too short under parallel test load.
        protocolTimeout: PROTOCOL_TIMEOUT_MS
      });
    } catch (err) {
      errorLogMessages.push(
        `[launch] Failed to launch ${candidate.label}: ` + /** @type {Error} */ (err).message
      );
    }
  }
  throw new Error('Could not launch any detected Chromium-family browser with Puppeteer.');
}

/**
 * Generate a very simple HTML shell. SVG is injected later via page.evaluate()
 * using DOMParser, so this page starts empty on purpose.
 * @returns {string} HTML document string with empty body for SVG injection
 */
function makeHtmlShell() {
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>SvgVisualBBox Test</title>
    <style>
      html, body {
        margin: 0;
        padding: 0;
        background: #ffffff;
      }
    </style>
  </head>
  <body>
    <!-- SVG will be injected here -->
  </body>
</html>`;
}

/**
 * Print help message and exit.
 */
function showHelp() {
  console.log(
    helpFormatter.renderHelp({
      toolName: 'sbb-test',
      tagline:
        'Diagnostic test runner — exercises every SvgVisualBBox library function on one SVG.',
      description:
        'Loads an SVG into headless Chromium, injects SvgVisualBBox.js, then runs every ' +
        'exported bbox function on the root element and on a randomly chosen child element. ' +
        'Writes structured JSON results and an error log to the current directory. Use this ' +
        'to verify that the library is computing visual bounding boxes correctly on a given ' +
        'SVG, or to capture diagnostics for bug reports.',
      usage: ['sbb-test <path/to/file.svg> [options]'],
      examples: [
        {
          title: 'Run all bbox functions on logo.svg:',
          command: 'sbb-test logo.svg'
        },
        {
          title: 'Test an asset and show detailed progress:',
          command: 'sbb-test assets/icon.svg --verbose'
        },
        {
          title: 'Quiet mode — print only pass/fail (good for CI):',
          command: 'sbb-test scene.svg --quiet'
        },
        {
          title: 'Pin frame 7 of an FBF.SVG before running the tests:',
          command: 'sbb-test scene.fbf.svg --fbf-frame 7'
        }
      ],
      commonOptions: helpFormatter.DEFAULT_COMMON_OPTIONS,
      options: [
        {
          name: 'quiet',
          type: 'boolean',
          description: 'Minimal output — only print the pass/fail test results.'
        },
        {
          name: 'verbose',
          type: 'boolean',
          description: 'Show detailed progress information for every step.'
        },
        {
          name: 'fbf-frame',
          type: 'number',
          valueLabel: '<N>',
          description:
            'FBF.SVG only: pin frame N (1-based) before running the tests so every bbox ' +
            'function exercises that specific frame instead of the union of all frames the ' +
            'SMIL timeline would visit. Single-file mode only.'
        }
      ],
      fbf: {
        flags: [
          {
            flag: '--fbf-frame <N>',
            description:
              "Pin frame N (1-based) of an FBF.SVG before running the tests. PROSKENION's " +
              '<use> is rewritten to #FRAMEnnnnn and its <animate> is dropped, so all bbox ' +
              'functions run against that single frame.'
          }
        ]
      },
      // WHY (TRDD-K315E61S): these rows are the codes measured on this tool; errors thrown into runCLI exit through getExitCode() (lib/cli-utils.cjs), so the old "2 = file not found" row was never true.
      exitCodes: [
        [0, 'Success — tests ran (see JSON for individual function results)'],
        [1, 'Runtime error (browser launch failed, library missing, etc.)'],
        [10, 'Invalid argument, e.g. an input path outside the allowed directories'],
        [20, 'Input file not found']
      ],
      notes:
        'Output files (written to the current directory): ' +
        '<basename>-bbox-results.json (test results) and ' +
        '<basename>-bbox-errors.log (errors and diagnostics). ' +
        'Functions tested: getSvgElementVisualBBoxTwoPassAggressive, ' +
        'getSvgElementsUnionVisualBBox, getSvgElementVisibleAndFullBBoxes, ' +
        'getSvgRootViewBoxExpansionForFullDrawing.'
    })
  );
  process.exit(0);
}

/**
 * Print version and exit.
 */
function showVersion() {
  console.log(`sbb-test v${getVersion()}`);
  process.exit(0);
}

/**
 * Main test runner.
 * @returns {Promise<void>} Resolves when test completes, writes results to JSON and log files
 */
async function runTest() {
  const args = consumeBackendFlags(process.argv.slice(2));

  // WHY: Print banner at the very start for consistent CLI branding
  printBanner('sbb-test', { quiet: false, json: false });

  // Handle --help and --version flags FIRST (before any validation)
  if (args.includes('--help') || args.includes('-h')) {
    showHelp();
  }
  if (args.includes('--version') || args.includes('-v')) {
    showVersion();
  }

  // WHY: Parse output verbosity flags for controlling console output
  const quietMode = args.includes('--quiet');
  const verboseMode = args.includes('--verbose');

  /**
   * Log function that respects quiet/verbose flags
   * @param {string} message - Message to log
   * @param {'info'|'verbose'|'result'} level - Log level (default: 'info')
   * @returns {void}
   */
  const log = (message, level = 'info') => {
    // WHY: Results always show regardless of flags (pass/fail output)
    if (level === 'result') {
      console.log(message);
      return;
    }
    // WHY: Quiet mode suppresses all non-result output
    if (quietMode) return;
    // WHY: Verbose messages only show when --verbose is set
    if (level === 'verbose' && !verboseMode) return;
    console.log(message);
  };

  // Display version header after flag checks (respects quiet mode)
  if (!quietMode) {
    printInfo(`sbb-test v${getVersion()} | svg-bbox toolkit\n`);
  }

  // WHY: Walk args once so --fbf-frame can consume its numeric value and
  // we can collect any positional file paths in the same pass. The earlier
  // args.find() approach couldn't read the value that followed --fbf-frame.
  /** @type {string[]} */
  const positional = [];
  /** @type {number|null} */
  let fbfFrame = null;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (!arg) continue;
    if (arg === '--fbf-frame') {
      // WHY: Pin a specific frame of an FBF.SVG (svg2fbf format) before
      // injecting the SVG so all four bbox functions exercise that single
      // frame rather than the union of frames PROSKENION animates over.
      const raw = args[++i];
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1) {
        throw new ValidationError(
          `--fbf-frame must be a positive integer (1-based frame number), got: ${raw}`
        );
      }
      fbfFrame = n;
    } else if (!arg.startsWith('-')) {
      positional.push(arg);
    }
    // WHY: Unknown flags (--quiet, --verbose, --help, --version) are
    // already handled above via args.includes(); silently skip them here
    // so we don't have to duplicate the option list.
  }

  // WHY: --fbf-frame N pins one specific frame, which only makes sense for
  // a single FBF.SVG input. sbb-test only ever processes one positional
  // file today, but enforce the invariant explicitly so future batch-mode
  // additions don't silently force every file to be FBF.
  if (fbfFrame !== null && positional.length > 1) {
    throw new ValidationError(
      'Cannot use --fbf-frame with multiple input files (single-file mode only).'
    );
  }

  const inputPath = positional[0];
  if (!inputPath) {
    throw new ValidationError(
      'Usage: node sbb-test.cjs path/to/file.svg\nUse --help for more information.'
    );
  }

  // WHY: Log verbose progress information when --verbose is set
  if (verboseMode && !quietMode) {
    log(`Processing file: ${inputPath}`, 'verbose');
  }

  // SECURITY: Validate and sanitize input path
  const safePath = validateFilePath(inputPath, {
    requiredExtensions: ['.svg'],
    mustExist: true
  });

  // SECURITY: Read SVG with size limit and validation
  // WHY `let` (not const): --fbf-frame may rewrite svgContent below to pin
  // a single FBF.SVG frame before sanitization runs.
  // WHY size limits are intentionally Infinity in lib/security-utils.cjs:
  // FBF.SVG files can pack millions of frames (multi-hour animations) into
  // a single SVG; capping the read would refuse legitimate inputs.
  let svgContent = readSVGFileSafe(safePath);

  // FBF.SVG: pin a specific frame BEFORE sanitization so the helper sees
  // the original PROSKENION/animate structure as authored. The pinned SVG
  // is still a normal SVG, so sanitization and the rest of the pipeline
  // work unchanged.
  if (typeof fbfFrame === 'number' && fbfFrame >= 1) {
    const pinned = extractFbfFrame(svgContent, fbfFrame);
    svgContent = pinned.svg;
    if (verboseMode && !quietMode) {
      log(
        `FBF: pinned frame ${pinned.frameNumber} (#${pinned.frameId}) of ${pinned.totalFrames}`,
        'verbose'
      );
    }
  }

  // SECURITY: Sanitize SVG content (remove scripts, event handlers)
  const sanitizedSvg = sanitizeSVGContent(svgContent);

  const baseName = path.basename(safePath, path.extname(safePath));
  const outJsonPath = path.resolve(process.cwd(), `${baseName}-bbox-results.json`);
  const errLogPath = path.resolve(process.cwd(), `${baseName}-bbox-errors.log`);

  /** @type {string[]} */
  const errorLogMessages = [];

  /** @type {import('puppeteer').Browser|null} */
  let browser = null;
  try {
    if (verboseMode && !quietMode) {
      log('Launching browser...', 'verbose');
    }
    browser = await launchBrowserWithFallback(errorLogMessages);
    if (verboseMode && !quietMode) {
      log('Browser launched successfully', 'verbose');
    }
  } catch (err) {
    // Type guard for unknown error
    const errorStack = err instanceof Error ? err.stack : String(err);
    errorLogMessages.push('[fatal] ' + errorStack);
    // SECURITY: Use writeFileSafe for error log
    const safeErrPath = validateOutputPath(errLogPath);
    writeFileSafe(safeErrPath, errorLogMessages.join('\n'), 'utf8');
    throw new Error(`Failed to launch browser; see error log: ${safeErrPath}`);
  }

  // WHY page is created INSIDE the try (issue #5, TRDD-BLQLP3CL): newPage()
  // used to run before the try, so when it rejected the finally below never
  // ran and the launched browser was left running. safeShutdown() accepts a
  // missing page, so a failure here still closes the browser.
  /** @type {import('puppeteer').Page|null} */
  let page = null;

  try {
    page = await browser.newPage();

    // SECURITY: Set page timeout
    page.setDefaultTimeout(BROWSER_TIMEOUT_MS);
    page.setDefaultNavigationTimeout(BROWSER_TIMEOUT_MS);

    // Collect page console + errors into error log
    page.on('console', (msg) => {
      const type = msg.type();
      const text = msg.text();
      errorLogMessages.push(`[page console ${type}] ${text}`);
    });

    page.on('pageerror', (err) => {
      errorLogMessages.push('[page error] ' + /** @type {Error} */ (err).stack);
    });

    // 1. Load a minimal HTML shell
    await page.setContent(makeHtmlShell(), { waitUntil: 'load' });

    // 2. Inject SvgVisualBBox.js (UMD) from local file
    const libPath = path.resolve(__dirname, 'SvgVisualBBox.js');
    if (!fs.existsSync(libPath)) {
      throw new Error('SvgVisualBBox.js not found at: ' + libPath);
    }
    await page.addScriptTag({ path: libPath });
    if (verboseMode && !quietMode) {
      log('SvgVisualBBox library injected', 'verbose');
    }

    // 3. Now run tests in the browser context
    if (verboseMode && !quietMode) {
      log('Running tests in browser context...', 'verbose');
    }
    const results = await page.evaluate(async (svgString) => {
      /* eslint-disable no-undef */
      /**
       * @type {{
       *   summary: { rootSvgId?: string|null, note?: string },
       *   rootVisibleAndFull: Object|null,
       *   randomElementInfo: { tagName: string, id: string|null, index: number }|null,
       *   randomVisibleAndFull: Object|null,
       *   randomAggressive: Object|null,
       *   unionRootAndRandom: Object|null,
       *   unionAll: Object|null,
       *   viewBoxExpansion: Object|null,
       *   errors: string[]
       * }}
       */
      const res = {
        summary: {},
        rootVisibleAndFull: null,
        randomElementInfo: null,
        randomVisibleAndFull: null,
        randomAggressive: null,
        unionRootAndRandom: null,
        unionAll: null,
        viewBoxExpansion: null,
        errors: []
      };

      try {
        if (!window.SvgVisualBBox) {
          throw new Error('SvgVisualBBox not found on window; library did not load.');
        }

        const SvgVisualBBox = window.SvgVisualBBox;

        // Parse and import SVG safely with DOMParser
        let parser;
        try {
          parser = new DOMParser();
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          throw new Error('DOMParser not available: ' + errMsg);
        }

        const svgDoc = parser.parseFromString(svgString, 'image/svg+xml');
        const originalSvg = svgDoc.documentElement;

        if (!originalSvg || originalSvg.nodeName.toLowerCase() !== 'svg') {
          throw new Error('Provided file does not appear to be a valid <svg> root.');
        }

        const importedSvg = document.importNode(originalSvg, true);

        // Ensure it has an id for easier debugging
        if (!importedSvg.id) {
          importedSvg.id = 'rootSvg';
        }

        document.body.appendChild(importedSvg);

        res.summary.rootSvgId = importedSvg.id || null;

        // --- 1) root: visible + full bboxes -----------------------
        try {
          res.rootVisibleAndFull = await SvgVisualBBox.getSvgElementVisibleAndFullBBoxes(
            importedSvg,
            {
              coarseFactor: 3,
              fineFactor: 24,
              useLayoutScale: true
            }
          );
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          res.errors.push('[rootVisibleAndFull] ' + errMsg);
        }

        // --- 2) pick a random element (excluding defs/metadata/etc.) -----
        const allCandidates = Array.from(importedSvg.querySelectorAll('*')).filter((el) => {
          const tag = el.tagName.toLowerCase();
          // skip non-rendering / meta elements
          if (['defs', 'title', 'desc', 'metadata', 'script', 'style'].includes(tag)) {
            return false;
          }
          // we also skip the root in this pool; we'll include it explicitly
          if (el === importedSvg) {
            return false;
          }
          return true;
        });

        /** @type {Element|null} */
        let randomElement = null;
        if (allCandidates.length > 0) {
          const index = Math.floor(Math.random() * allCandidates.length);
          const selectedElement = allCandidates[index];
          // WHY: Type guard for array access - Math.random() index should always
          // be valid, but TypeScript can't prove array[index] is defined. We set
          // a note instead of throwing because this is a non-critical test path.
          if (!selectedElement) {
            res.summary.note = 'Failed to select random element from candidates.';
          } else {
            randomElement = selectedElement;

            res.randomElementInfo = {
              tagName: randomElement.tagName,
              id: randomElement.id || null,
              index
            };

            // random element visible+full
            try {
              res.randomVisibleAndFull = await SvgVisualBBox.getSvgElementVisibleAndFullBBoxes(
                randomElement,
                {
                  coarseFactor: 3,
                  fineFactor: 24,
                  useLayoutScale: true
                }
              );
            } catch (e) {
              const errMsg = e instanceof Error ? e.message : String(e);
              res.errors.push('[randomVisibleAndFull] ' + errMsg);
            }

            // random element aggressive direct bbox
            try {
              res.randomAggressive = await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive(
                randomElement,
                {
                  mode: 'clipped', // test default mode
                  coarseFactor: 3,
                  fineFactor: 24,
                  useLayoutScale: true
                }
              );
            } catch (e) {
              const errMsg = e instanceof Error ? e.message : String(e);
              res.errors.push('[randomAggressive] ' + errMsg);
            }

            // --- 3) union of root + random element -------------------------
            try {
              res.unionRootAndRandom = await SvgVisualBBox.getSvgElementsUnionVisualBBox(
                [importedSvg, randomElement],
                {
                  mode: 'clipped',
                  coarseFactor: 3,
                  fineFactor: 24,
                  useLayoutScale: true
                }
              );
            } catch (e) {
              const errMsg = e instanceof Error ? e.message : String(e);
              res.errors.push('[unionRootAndRandom] ' + errMsg);
            }
          }
        } else {
          res.summary.note = 'No suitable random elements found (only defs/metadata).';
        }

        // --- 4) union of *all* drawable elements (if any) ---------------
        if (allCandidates.length > 0) {
          // @ts-ignore - concat types work correctly at runtime
          const unionTargets = [importedSvg].concat(allCandidates.slice(0, 20)); // limit for sanity
          try {
            res.unionAll = await SvgVisualBBox.getSvgElementsUnionVisualBBox(unionTargets, {
              mode: 'clipped',
              coarseFactor: 3,
              fineFactor: 24,
              useLayoutScale: true
            });
          } catch (e) {
            const errMsg = e instanceof Error ? e.message : String(e);
            res.errors.push('[unionAll] ' + errMsg);
          }
        }

        // --- 5) root: viewBox expansion for full drawing ----------------
        try {
          // @ts-ignore - getSvgRootViewBoxExpansionForFullDrawing exists at runtime
          res.viewBoxExpansion = await SvgVisualBBox.getSvgRootViewBoxExpansionForFullDrawing(
            importedSvg,
            {
              coarseFactor: 3,
              fineFactor: 24,
              useLayoutScale: true
            }
          );
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          res.errors.push('[viewBoxExpansion] ' + errMsg);
        }
      } catch (e) {
        const errInfo = e instanceof Error ? e.stack || e.message : String(e);
        res.errors.push('[top-level evaluate] ' + errInfo);
      }

      return res;
      /* eslint-enable no-undef */
    }, sanitizedSvg);

    // SECURITY: Write output JSON with path validation
    const safeJsonPath = validateOutputPath(outJsonPath, {
      requiredExtensions: ['.json']
    });
    writeFileSafe(safeJsonPath, JSON.stringify(results, null, 2), 'utf8');

    // Append any page-accumulated errors to error log
    if (results && Array.isArray(results.errors) && results.errors.length > 0) {
      errorLogMessages.push('--- errors from browser context ---');
      for (const msg of results.errors) {
        errorLogMessages.push(msg);
      }
    }

    // SECURITY: Write error log with path validation
    const safeErrPath = validateOutputPath(errLogPath);
    writeFileSafe(safeErrPath, errorLogMessages.join('\n'), 'utf8');

    // WHY: Always show test results (pass/fail), respecting quiet mode for extra info
    if (quietMode) {
      // WHY: In quiet mode, just show minimal pass/fail summary
      const errorCount = results && Array.isArray(results.errors) ? results.errors.length : 0;
      console.log(errorCount === 0 ? 'PASS' : `FAIL (${errorCount} errors)`);
    } else {
      printSuccess(`Results written to: ${safeJsonPath}`);
      printInfo(`Errors written to: ${safeErrPath}`);
      // WHY: Verbose mode shows additional test execution details
      if (verboseMode && results) {
        log(`Tests completed. Errors: ${results.errors?.length || 0}`, 'verbose');
        if (results.randomElementInfo) {
          log(
            `Random element tested: <${results.randomElementInfo.tagName}> (index: ${results.randomElementInfo.index})`,
            'verbose'
          );
        }
      }
    }
  } catch (err) {
    // Type guard for unknown error
    const errorStack = err instanceof Error ? err.stack : String(err);
    errorLogMessages.push('[fatal in runTest] ' + errorStack);
    // SECURITY: Write error log with path validation
    const safeErrPath = validateOutputPath(errLogPath);
    writeFileSafe(safeErrPath, errorLogMessages.join('\n'), 'utf8');
    throw new Error(`Fatal error; see error log: ${safeErrPath}`);
  } finally {
    // SECURITY: Ensure browser is always cleaned up
    // WHY safeShutdown: closes if launched, disconnects if connected to
    // shared Chromium (prevents tests from killing the shared instance).
    if (browser) {
      try {
        await safeShutdown(browser, page || undefined);
      } catch {
        // WHY: safeShutdown can throw if browser crashed or connection was
        // lost. Force-killing ensures no zombie Chrome processes remain. We
        // swallow the error because cleanup should not cause test failure.
        // (Only relevant in launch mode; connect mode has nothing to kill.)
        const browserProcess = browser.process();
        if (browserProcess) {
          browserProcess.kill('SIGKILL');
        }
      }
    }
  }
}

// Run CLI only when invoked directly. When required by tests via
// in-process-cli helper, expose main() so it can be called without spawning
// a subprocess.
if (require.main === module) {
  runCLI(runTest);
}

// WHY bare runTest (not runCLI(runTest)): tests handle exit-code capture themselves.
// WHY _internals: unit tests drive the launch fallback with stubbed browsers.
module.exports = { main: runTest, _internals: { launchBrowserWithFallback } };
