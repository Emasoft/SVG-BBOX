#!/usr/bin/env node
/**
 * sbb-inkscape-getbbox.cjs - Get bounding box using Inkscape's query commands
 *
 * This tool demonstrates Inkscape's bbox calculation for comparison
 * with SvgVisualBBox and Chrome .getBBox() methods.
 *
 * Requires Inkscape to be installed on your system.
 * Part of the svg-bbox toolkit - Inkscape Tools Collection.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { getVersion } = require('./version.cjs');

// Import CLI utilities including shared JSON output function
// WHY: writeJSONOutput centralizes JSON output handling (DRY principle)
// DO NOT: Implement custom saveJSON - use writeJSONOutput instead
// NOTE: printSuccess removed - writeJSONOutput handles success feedback internally
const {
  runCLI,
  printError,
  printBanner,
  writeJSONOutput,
  isMissingFlagValue
} = require('./lib/cli-utils.cjs');
const { validateFilePath, VALID_ID_PATTERN } = require('./lib/security-utils.cjs');

// FBF.SVG (Frame-By-Frame SVG, https://github.com/Emasoft/svg2fbf) helper.
// WHY: --fbf-frame N pins PROSKENION to one frame BEFORE Inkscape sees the
// file, so the bbox describes that single frame instead of the full
// PROSKENION area the SMIL animation would span across all frames. Inkscape
// is a binary that takes a file path, so we materialize the pinned SVG into
// a unique temp file and pass that path; the temp file is always deleted in
// `finally` (even on Inkscape failure).
const { extractFbfFrame } = require('./lib/fbf.cjs');

// Shared inkscape startup-jitter + generous timeouts. The jitter
// staggers parallel tool invocations under test/CI load so they don't
// all fight the font-cache lock at the same wall-clock instant; the
// timeouts give Inkscape enough headroom on font-heavy systems where a
// cold launch can take a minute or more (10 000+ fonts on macOS).
// See `lib/inkscape-utils.cjs` for the full rationale.
const {
  applyStartupJitter,
  INKSCAPE_DETECT_TIMEOUT_MS,
  INKSCAPE_QUERY_TIMEOUT_MS
} = require('./lib/inkscape-utils.cjs');

const helpFormatter = require('./lib/help-formatter.cjs');

const execFilePromise = promisify(execFile);

const INKSCAPE_VERSION_TIMEOUT = INKSCAPE_DETECT_TIMEOUT_MS;
const INKSCAPE_QUERY_TIMEOUT = INKSCAPE_QUERY_TIMEOUT_MS;

// WHY: Common installation paths for Inkscape across different platforms
// Users may have Inkscape installed in non-PATH locations
const INKSCAPE_COMMON_PATHS = [
  'inkscape', // PATH lookup
  '/opt/homebrew/bin/inkscape', // macOS Homebrew ARM
  '/usr/local/bin/inkscape', // macOS Homebrew Intel
  '/usr/bin/inkscape', // Linux
  '/Applications/Inkscape.app/Contents/MacOS/inkscape', // macOS app bundle
  'C:\\Program Files\\Inkscape\\bin\\inkscape.exe' // Windows
];

// Module-level variable to store discovered Inkscape path
// WHY: Avoids re-discovering path for each operation
/** @type {string | null} */
let discoveredInkscapePath = null;

/**
 * @typedef {Object} BBox
 * @property {number} x - X coordinate
 * @property {number} y - Y coordinate
 * @property {number} width - Width
 * @property {number} height - Height
 */

/**
 * @typedef {Object} BBoxResult
 * @property {BBox} [bbox] - Bounding box if found
 * @property {string} [error] - Error message if failed
 * @property {number} [objectCount] - Number of objects (for whole content)
 * @property {{id: string}} [element] - Element info
 */

/**
 * @typedef {Object} InkscapeResult
 * @property {string} filename - SVG filename
 * @property {string} path - Full path to SVG
 * @property {Record<string, BBoxResult>} results - Results keyed by element ID
 */

/**
 * @typedef {Object} InkscapeOptions
 * @property {string} inputFile - Input SVG file path
 * @property {string[]} elementIds - Element IDs to get bbox for
 * @property {number | null} [fbfFrame] - 1-based FBF.SVG frame to pin before query
 */

/**
 * @typedef {Object} CLIOptions
 * @property {string | null} json - JSON output path or null
 * @property {string} input - Input SVG file path
 * @property {string[]} elementIds - Element IDs to query
 * @property {string | null} inkscapePath - Custom Inkscape executable path
 * @property {number | null} fbfFrame - 1-based FBF.SVG frame to pin before query
 */

/**
 * Get bbox using Inkscape query commands
 * @param {InkscapeOptions} options - Options with inputFile and elementIds
 * @returns {Promise<InkscapeResult>} Result with filename, path, and results
 */
async function getBBoxWithInkscape(options) {
  const { inputFile, elementIds, fbfFrame = null } = options;

  // Stagger parallel inkscape launches under test/CI to avoid font-cache
  // lock contention. No-op for interactive CLI use. See lib/inkscape-utils.cjs.
  await applyStartupJitter();

  // Validate input file
  const safePath = validateFilePath(inputFile, {
    requiredExtensions: ['.svg'],
    mustExist: true
  });

  /** @type {Record<string, BBoxResult>} */
  const results = {};

  // WHY: Use discovered path instead of hardcoded 'inkscape' for cross-platform compatibility
  const inkscapeCmd = discoveredInkscapePath || 'inkscape';

  // FBF.SVG: pin a specific frame BEFORE invoking Inkscape. Inkscape takes
  // a file path (not a string), so we materialize the pinned SVG into a
  // unique temp file (pid+timestamp+frameId prevents collision when the
  // tool is invoked in parallel) and pass that temp path to Inkscape. The
  // temp file is always removed in `finally`, even if Inkscape fails.
  /** @type {string} */
  let pathForInkscape = safePath;
  /** @type {string | null} */
  let tempFbfFile = null;
  if (typeof fbfFrame === 'number' && fbfFrame >= 1) {
    const srcContent = fs.readFileSync(safePath, 'utf8');
    const pinned = extractFbfFrame(srcContent, fbfFrame);
    tempFbfFile = path.join(
      os.tmpdir(),
      `sbb-fbf-${process.pid}-${Date.now()}-${pinned.frameId}.svg`
    );
    fs.writeFileSync(tempFbfFile, pinned.svg, 'utf8');
    pathForInkscape = tempFbfFile;
  }

  try {
    // If no element IDs specified, get whole document bbox
    if (elementIds.length === 0) {
      try {
        // Query all objects in the file
        const { stdout } = await execFilePromise(inkscapeCmd, ['--query-all', pathForInkscape], {
          timeout: INKSCAPE_QUERY_TIMEOUT
        });

        const lines = stdout.trim().split('\n');
        if (lines.length === 0 || !lines[0]) {
          results['WHOLE CONTENT'] = { error: 'No objects found' };
        } else {
          // Parse first object as representative
          const firstLine = lines[0];
          const parts = firstLine.split(',');
          if (parts.length >= 5) {
            // Extract coordinates - parts[0] is the ID, parts[1-4] are x,y,width,height
            // WHY: parseFloat returns NaN for invalid input, not null/undefined
            // so we must explicitly check for NaN and use 0 as fallback
            /**
             * @param {string | undefined} str
             * @returns {number}
             */
            const parseCoord = (str) => {
              const val = parseFloat(str || '');
              return Number.isNaN(val) ? 0 : val;
            };
            results['WHOLE CONTENT'] = {
              bbox: {
                x: parseCoord(parts[1]),
                y: parseCoord(parts[2]),
                width: parseCoord(parts[3]),
                height: parseCoord(parts[4])
              },
              objectCount: lines.length
            };
          }
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        results['WHOLE CONTENT'] = { error: message };
      }
    } else {
      // Get bbox for each element ID
      for (const id of elementIds) {
        // WHY: Validate ID format before passing to Inkscape to prevent command injection
        // IDs are passed via --query-id flag and could contain shell metacharacters
        // VALID_ID_PATTERN ensures IDs match XML spec: start with letter/underscore, followed by word chars, periods, hyphens
        if (!VALID_ID_PATTERN.test(id)) {
          results[id] = {
            error: `Invalid ID format: "${id}". IDs must start with a letter or underscore, followed by letters, digits, underscores, periods, or hyphens.`
          };
          continue;
        }

        try {
          const { stdout } = await execFilePromise(
            inkscapeCmd,
            [
              `--query-id=${id}`,
              '--query-x',
              '--query-y',
              '--query-width',
              '--query-height',
              pathForInkscape
            ],
            {
              timeout: INKSCAPE_QUERY_TIMEOUT
            }
          );

          const lines = stdout.trim().split('\n');
          if (lines.length >= 4) {
            // WHY: parseFloat returns NaN for invalid input, not null/undefined
            // so we must explicitly check for NaN and use 0 as fallback
            /**
             * @param {string | undefined} str
             * @returns {number}
             */
            const parseCoord = (str) => {
              const val = parseFloat(str || '');
              return Number.isNaN(val) ? 0 : val;
            };
            const x = parseCoord(lines[0]);
            const y = parseCoord(lines[1]);
            const width = parseCoord(lines[2]);
            const height = parseCoord(lines[3]);
            results[id] = {
              bbox: { x, y, width, height },
              element: { id }
            };
          } else {
            results[id] = { error: 'Element not found or query failed' };
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          results[id] = { error: message };
        }
      }
    }

    return {
      filename: path.basename(safePath),
      path: safePath,
      results
    };
  } finally {
    // WHY: Always clean up the temp FBF file, even if Inkscape failed.
    // Best-effort: swallow errors to avoid masking the real error from the
    // try block (and because temp-dir cleanup is non-critical anyway).
    if (tempFbfFile) {
      try {
        fs.unlinkSync(tempFbfFile);
      } catch {
        /* swallow — best-effort cleanup of FBF temp file */
      }
    }
  }
}

/**
 * Format bbox for console output
 * @param {BBoxResult | null} bbox - Bounding box result to format
 * @returns {string} Formatted string representation
 */
function formatBBox(bbox) {
  if (!bbox) {
    return 'null';
  }
  if (bbox.error) {
    return `ERROR: ${bbox.error}`;
  }
  const b = bbox.bbox;
  if (!b) {
    return 'null';
  }
  let result = `{x: ${b.x.toFixed(2)}, y: ${b.y.toFixed(2)}, width: ${b.width.toFixed(2)}, height: ${b.height.toFixed(2)}}`;
  if (bbox.objectCount) {
    result += ` (${bbox.objectCount} objects total)`;
  }
  return result;
}

/**
 * Print results to console
 * @param {InkscapeResult} result - Result from getBBoxWithInkscape
 * @returns {void}
 */
function printResults(result) {
  console.log(`\nSVG: ${result.path}`);

  const keys = Object.keys(result.results);
  keys.forEach((key, idx) => {
    const isLast = idx === keys.length - 1;
    const prefix = isLast ? '└─' : '├─';
    // Use nullish coalescing to handle potential undefined (for type safety)
    const bboxResult = result.results[key] ?? null;
    console.log(`${prefix} ${key}: ${formatBBox(bboxResult)}`);
  });
}

/**
 * Save results as JSON.
 *
 * DELEGATES TO: writeJSONOutput (lib/cli-utils.cjs)
 * WHY: Centralized JSON output handling ensures consistent behavior across all CLI tools
 * DO NOT: Implement custom JSON output logic here - use writeJSONOutput
 *
 * @param {InkscapeResult} result - Result object with path and results properties
 * @param {string} outputPath - Output JSON file path, or `-` for stdout
 * @returns {void}
 */
function saveJSON(result, outputPath) {
  // Transform result into path-keyed object (consistent with sbb-getbbox format)
  /** @type {Record<string, Record<string, BBoxResult>>} */
  const json = {};
  json[result.path] = result.results;

  // DELEGATE: Use shared writeJSONOutput for all JSON output handling
  // WHY: DRY principle - centralized logic for stdout, file validation, EPIPE handling
  writeJSONOutput(json, outputPath);
}

/**
 * Print help message using the unified help formatter.
 * @returns {void}
 */
function printHelp() {
  console.log(
    helpFormatter.renderHelp({
      toolName: 'sbb-inkscape-getbbox',
      tagline: 'Compute SVG bounding boxes using the Inkscape CLI (--query-x/y/width/height).',
      description:
        "Invokes Inkscape's built-in geometry query commands (--query-x, --query-y, " +
        '--query-width, --query-height) to compute the bounding box of one or more elements ' +
        'in an SVG file. With no element IDs, it queries the whole drawing. Output is human ' +
        'text by default; use --json to capture machine-readable results. Inkscape often ' +
        'UNDERSIZES text vs the actual visual bbox in browsers — use sbb-getbbox for ' +
        'pixel-accurate results, or sbb-chrome-getbbox for the Chromium .getBBox() variant. ' +
        'Inkscape must be installed and on $PATH, or pointed to via --inkscape-path.',
      usage: [
        'sbb-inkscape-getbbox <input.svg> [options]',
        'sbb-inkscape-getbbox <input.svg> <element-id>... [options]',
        'sbb-inkscape-getbbox <input.svg> --json <results.json> [options]'
      ],
      examples: [
        {
          title: 'Compute the bbox of the whole drawing:',
          command: 'sbb-inkscape-getbbox drawing.svg'
        },
        {
          title: 'Compute bboxes for specific elements (positional IDs):',
          command: 'sbb-inkscape-getbbox drawing.svg text39 rect42 path55'
        },
        {
          title: 'Save results as JSON to a file:',
          command: 'sbb-inkscape-getbbox drawing.svg text39 --json results.json'
        },
        {
          title: 'Stream JSON results to stdout (use "-"):',
          command: 'sbb-inkscape-getbbox drawing.svg --json -'
        },
        {
          title: 'Use a custom Inkscape executable (macOS Homebrew ARM):',
          command: 'sbb-inkscape-getbbox drawing.svg --inkscape-path /opt/homebrew/bin/inkscape'
        },
        {
          title: 'Use the Inkscape.app bundle binary on macOS:',
          command:
            'sbb-inkscape-getbbox drawing.svg --inkscape-path /Applications/Inkscape.app/Contents/MacOS/inkscape'
        },
        {
          title: 'Pin frame 3 of an FBF.SVG before computing the bbox:',
          command: 'sbb-inkscape-getbbox animation.fbf.svg --fbf-frame 3'
        }
      ],
      commonOptions: helpFormatter.DEFAULT_COMMON_OPTIONS,
      options: [
        {
          name: 'json',
          type: 'string',
          valueLabel: '<path|->',
          description:
            'Save results as JSON to the given path. Use "-" to stream JSON to stdout instead.'
        },
        {
          name: 'inkscape-path',
          type: 'string',
          valueLabel: '<path>',
          description:
            'Specify custom Inkscape executable path. Overrides $PATH discovery. ' +
            'Useful when Inkscape is installed in a non-standard location (e.g. macOS ' +
            '.app bundle, custom build).'
        },
        {
          name: 'fbf-frame',
          type: 'number',
          valueLabel: '<N>',
          description:
            'FBF.SVG only: pin frame N (1-based) before invoking Inkscape. The PROSKENION ' +
            '<use> is rewritten to #FRAMEnnnnn and its <animate> is dropped, so the bbox ' +
            'describes that specific frame instead of the union the SMIL animation would ' +
            'span across all frames. Single-file mode only.'
        }
      ],
      fbf: {
        flags: [
          {
            flag: '--fbf-frame <N>',
            description:
              "Pin frame N (1-based) of an FBF.SVG before querying. PROSKENION's <use> is " +
              'rewritten to #FRAMEnnnnn and its <animate> is dropped, so the bbox describes ' +
              'that specific frame instead of the union across all PROSKENION targets.'
          }
        ]
      },
      environment: { inkscape: true },
      // WHY: an unknown flag and a missing input file exit 1 (measured); Inkscape not found
      // also calls process.exit(1), and the input path check, which runs after Inkscape is
      // found, throws a ValidationError that runCLI maps to 10 (both read in the code).
      exitCodes: [
        [0, 'Success — bbox(es) computed and reported'],
        [1, 'Invalid argument, input file not found, Inkscape not found, or Inkscape failure'],
        [10, 'Input path outside the current directory, or not a .svg file']
      ],
      notes:
        "COMPARISON NOTES: Inkscape's --query-* commands often UNDERSIZE text elements due " +
        "to font rendering differences vs the browser, and depend on Inkscape's internal " +
        'SVG renderer. For pixel-accurate visual bboxes use sbb-getbbox (SvgVisualBBox); for ' +
        "Chrome's native .getBBox() (which often OVERSIZES vertically) use sbb-chrome-getbbox."
    })
  );
}

/**
 * Check if Inkscape is available and return the working path
 * WHY: Inkscape may be installed in non-PATH locations depending on platform/installation method
 *
 * @param {string | null} customPath - Custom Inkscape path specified by user
 * @returns {Promise<{found: boolean, path: string | null, checkedPaths: Array<{path: string, status: string}>}>}
 *          Result object with found status, working path, and list of checked paths with their status
 */
async function checkInkscapeAvailable(customPath = null) {
  /** @type {Array<{path: string, status: string}>} */
  const checkedPaths = [];

  // If custom path provided, only check that path
  if (customPath) {
    try {
      await execFilePromise(customPath, ['--version'], {
        timeout: INKSCAPE_VERSION_TIMEOUT
      });
      checkedPaths.push({ path: customPath, status: 'found' });
      return { found: true, path: customPath, checkedPaths };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      checkedPaths.push({ path: customPath, status: `not found (${message})` });
      return { found: false, path: null, checkedPaths };
    }
  }

  // Try each common path
  for (const inkscapePath of INKSCAPE_COMMON_PATHS) {
    try {
      await execFilePromise(inkscapePath, ['--version'], {
        timeout: INKSCAPE_VERSION_TIMEOUT
      });
      // WHY: Mark as found and return immediately on success
      checkedPaths.push({ path: inkscapePath, status: 'found' });
      return { found: true, path: inkscapePath, checkedPaths };
    } catch {
      // WHY: Track failed paths for detailed error message
      checkedPaths.push({ path: inkscapePath, status: 'not found' });
    }
  }

  return { found: false, path: null, checkedPaths };
}

/**
 * Parse command line arguments
 * @param {string[]} argv - Command line arguments (process.argv)
 * @returns {CLIOptions} Parsed options
 */
function parseArgs(argv) {
  const args = argv.slice(2);

  // Check for --help
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    printHelp();
    process.exit(0);
  }

  // Check for --version
  if (args.includes('--version') || args.includes('-v')) {
    console.log(getVersion());
    process.exit(0);
  }

  /** @type {string[]} */
  const positional = [];
  /** @type {CLIOptions} */
  const options = {
    json: null,
    input: '',
    elementIds: [],
    inkscapePath: null,
    fbfFrame: null
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    // Skip undefined entries (for type safety)
    if (!arg) {
      continue;
    }
    if (arg.startsWith('--')) {
      const parts = arg.split('=');
      const key = parts[0] ?? '';
      const val = parts[1];
      const name = key.replace(/^--/, '');
      const next = typeof val === 'undefined' ? args[i + 1] : val;

      function useNext() {
        if (typeof val === 'undefined') {
          i++;
        }
      }

      // WHY (TRDD-KQNXEFDV): a value flag must not take the next flag as its value
      // (--json --bogus used to hide --bogus). --flag=value still takes anything.
      const takesValue = ['json', 'inkscape-path', 'fbf-frame'].includes(name);
      if (takesValue && val === undefined && isMissingFlagValue(args[i + 1])) {
        printError(`Missing value for flag: ${key}`);
        process.exit(1);
      }
      switch (name) {
        case 'json':
          options.json = next ?? null;
          useNext();
          break;
        case 'inkscape-path':
          options.inkscapePath = next ?? null;
          useNext();
          break;
        case 'fbf-frame': {
          // WHY: --fbf-frame N pins one specific frame of an FBF.SVG (the
          // format produced by https://github.com/Emasoft/svg2fbf) before
          // running Inkscape, so the resulting bbox describes that single
          // frame instead of the full PROSKENION area the SMIL animation
          // would visit. Must be a positive integer (1-based).
          const raw = next;
          const n = Number(raw);
          if (!Number.isInteger(n) || n < 1) {
            printError('--fbf-frame must be a positive integer (1-based)');
            process.exit(1);
          }
          options.fbfFrame = n;
          useNext();
          break;
        }
        default:
          printError(`Unknown option: ${key}`);
          process.exit(1);
      }
    } else {
      positional.push(arg);
    }
  }

  // Validate required arguments
  if (positional.length < 1) {
    printError('Missing required argument: input.svg');
    console.log('\nUsage: sbb-inkscape-getbbox <input.svg> [element-ids...] [options]');
    process.exit(1);
  }

  // Assign input (guaranteed to exist after length check above)
  const inputFile = positional[0];
  if (!inputFile) {
    printError('Missing required argument: input.svg');
    process.exit(1);
  }
  options.input = inputFile;
  options.elementIds = positional.slice(1);

  // Check input file exists
  if (!fs.existsSync(options.input)) {
    printError(`Input file not found: ${options.input}`);
    process.exit(1);
  }

  return options;
}

/**
 * Main CLI entry point
 * @returns {Promise<void>}
 */
async function main() {
  // Parse args first to get custom inkscape path if provided
  const options = parseArgs(process.argv);

  // WHY: Print banner after parsing args so we can check json flag
  // Banner is suppressed in JSON mode to keep output machine-parseable
  printBanner('sbb-inkscape-getbbox', { quiet: false, json: !!options.json });

  // Check if Inkscape is available (with optional custom path)
  const inkscapeCheck = await checkInkscapeAvailable(options.inkscapePath);
  if (!inkscapeCheck.found) {
    // WHY: Detailed error message helps users diagnose installation issues
    printError('Inkscape not found. Checked:');
    for (const check of inkscapeCheck.checkedPaths) {
      console.log(`  - ${check.path}: ${check.status}`);
    }
    console.log('');
    console.log('Install Inkscape or specify path with --inkscape-path <path>');
    process.exit(1);
  }

  // WHY: Store discovered path for use by getBBoxWithInkscape
  discoveredInkscapePath = inkscapeCheck.path;

  // Get bbox using Inkscape
  const result = await getBBoxWithInkscape({
    inputFile: options.input,
    elementIds: options.elementIds,
    fbfFrame: options.fbfFrame
  });

  // Output results
  if (options.json) {
    saveJSON(result, options.json);
  } else {
    printResults(result);
  }
}

// Run CLI only when invoked directly. When required by tests via
// in-process-cli helper, expose main() so it can be called without spawning
// a subprocess.
if (require.main === module) {
  runCLI(main);
}

// WHY bare main (not runCLI(main)): tests handle exit-code capture themselves.
module.exports = {
  main,
  getBBoxWithInkscape
};
