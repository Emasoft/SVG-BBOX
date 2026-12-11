#!/usr/bin/env node
/**
 * Fix SVG files missing width/height/viewBox using Puppeteer + SvgVisualBBox.
 *
 * Usage:
 *   node sbb-fix-viewbox.cjs input.svg [output.svg] [--auto-open]
 *
 * If output.svg is omitted, the script writes a new file named:
 *   <input>.fixed.svg
 *
 * Options:
 *   --auto-open: Automatically open the fixed SVG in Chrome/Chromium ONLY
 *                (other browsers have poor SVG support)
 *
 * What it does:
 *   - Loads the SVG into a headless browser.
 *   - Injects SvgVisualBBox.js.
 *   - Computes the full visual bbox of the root <svg> (unclipped).
 *   - If the <svg> has no viewBox, sets viewBox to that bbox.
 *   - If width/height are missing, synthesizes them from the viewBox and aspect ratio.
 *   - Serializes the updated SVG and saves it.
 *
 * OUTPUT FORMAT CONTRACT - DO NOT CHANGE:
 *   This tool's output format is a design requirement. Other tools in the svg-bbox
 *   toolkit depend on this tool as a subprocess and rely on the output being a valid
 *   SVG file with properly set viewBox, width, and height attributes.
 *
 *   Dependencies:
 *   - sbb-compare.cjs calls this tool via subprocess to regenerate missing viewBox
 *     before performing aspect ratio comparisons. It expects the output file to be
 *     a valid SVG with viewBox/width/height attributes.
 *
 *   Any changes to the output format would require updating dependent tools.
 */

const fs = require('fs');
const path = require('path');
const { openInChrome } = require('./browser-utils.cjs');
const { printVersion } = require('./version.cjs');
const {
  BROWSER_TIMEOUT_MS,
  FONT_TIMEOUT_MS,
  PROTOCOL_TIMEOUT_MS
} = require('./config/timeouts.cjs');
// WHY launchOrConnect/safeShutdown: see lib/puppeteer-utils.cjs.
const { launchOrConnect, safeShutdown } = require('./lib/puppeteer-utils.cjs');
const { consumeBackendFlags } = require('./lib/browser-backend.cjs');

// SECURITY: Import security utilities
const {
  validateFilePath,
  validateOutputPath,
  readSVGFileSafe,
  sanitizeSVGContent,
  writeFileSafe,
  SHELL_METACHARACTERS,
  ValidationError,
  FileSystemError
} = require('./lib/security-utils.cjs');

// FBF.SVG (Frame-By-Frame SVG, https://github.com/Emasoft/svg2fbf) helper.
// Used by --fbf-frame N to pin PROSKENION to a specific frame so the
// fixed viewBox describes that frame rather than the union of all frames.
const { extractFbfFrame } = require('./lib/fbf.cjs');

const {
  runCLI,
  printBanner,
  printSuccess,
  printError,
  printInfo,
  printWarning,
  isMissingFlagValue
} = require('./lib/cli-utils.cjs');
const helpFormatter = require('./lib/help-formatter.cjs');

// WHY: Module-level flags for quiet/verbose mode
// Set by main() after parsing args, used by logging helpers
let MODULE_QUIET = false;
let MODULE_VERBOSE = false;

/**
 * Log a message if not in quiet mode.
 * @param {string} message - Message to log
 */
function log(message) {
  if (!MODULE_QUIET) {
    console.log(message);
  }
}

/**
 * Log a verbose message (only in verbose mode, never in quiet mode).
 * @param {string} message - Message to log
 */
function logVerbose(message) {
  if (MODULE_VERBOSE && !MODULE_QUIET) {
    console.log(message);
  }
}

/**
 * Log an info message if not in quiet mode.
 * @param {string} message - Message to log
 */
function logInfo(message) {
  if (!MODULE_QUIET) {
    printInfo(message);
  }
}

/**
 * Log a success message if not in quiet mode.
 * @param {string} message - Message to log
 */
function logSuccess(message) {
  if (!MODULE_QUIET) {
    printSuccess(message);
  }
}

/**
 * Log a warning message (always shown, even in quiet mode for safety).
 * @param {string} message - Message to log
 */
function logWarning(message) {
  // WHY: Warnings are always shown for safety, even in quiet mode
  printWarning(message);
}

/**
 * Print help message and usage instructions using the unified help formatter.
 * @returns {void}
 */
function printHelp() {
  console.log(
    helpFormatter.renderHelp({
      toolName: 'sbb-fix-viewbox',
      tagline: 'Repair SVGs that are missing viewBox, width, or height attributes.',
      description:
        'Renders the SVG with headless Chromium, computes the full visual bbox of all ' +
        'content, then synthesises a correct viewBox and dimensions. Handy for SVG ' +
        'exports from design tools that omit those attributes (the SVG appears blank ' +
        'in browsers without them).',
      usage: [
        'sbb-fix-viewbox <input.svg> [output.svg] [options]',
        'sbb-fix-viewbox --batch <files.txt> [options]'
      ],
      examples: [
        {
          title: 'Fix one SVG (output auto-named broken_fixed.svg):',
          command: 'sbb-fix-viewbox broken.svg'
        },
        {
          title: 'Fix with explicit output path:',
          command: 'sbb-fix-viewbox broken.svg repaired.svg'
        },
        {
          title: 'Fix in place (overwrites input — loses original viewBox):',
          command: 'sbb-fix-viewbox broken.svg --overwrite'
        },
        {
          title: 'Fix and force-regenerate even if viewBox already exists:',
          command: 'sbb-fix-viewbox already-has-vbox.svg --force'
        },
        {
          title: 'Batch-fix many SVGs listed in a text file:',
          command: 'sbb-fix-viewbox --batch files.txt'
        },
        {
          title: 'Pin frame 3 of an FBF.SVG before computing the viewBox:',
          command: 'sbb-fix-viewbox animation.fbf.svg --fbf-frame 3'
        }
      ],
      commonOptions: helpFormatter.DEFAULT_COMMON_OPTIONS,
      options: [
        {
          name: 'batch',
          type: 'string',
          valueLabel: '<files.txt>',
          description:
            'Process many SVGs in one run. See the BATCH MODE section below for the file format.'
        },
        {
          name: 'force',
          type: 'boolean',
          description: 'Force-regenerate viewBox and dimensions even when the SVG already has them.'
        },
        {
          name: 'overwrite',
          type: 'boolean',
          description:
            'Overwrite the input file in place. Use with caution — the original ' +
            'viewBox/width/height are lost.'
        },
        {
          name: 'auto-open',
          type: 'boolean',
          description: 'Open the fixed SVG in Chrome/Chromium when done (single-file mode only).'
        },
        {
          name: 'fbf-frame',
          type: 'number',
          valueLabel: '<N>',
          description:
            'FBF.SVG only: pin frame N (1-based) before computing the viewBox so the ' +
            'result describes that specific frame instead of the union across all frames. ' +
            'Single-file mode only.'
        },
        {
          name: 'quiet',
          type: 'boolean',
          description: 'Minimal output — only print the output file path.'
        },
        {
          name: 'verbose',
          type: 'boolean',
          description: 'Show detailed progress information.'
        }
      ],
      batch: {
        flag: '--batch',
        argLabel: '<files.txt>',
        formatBody:
          'A UTF-8 text file with one entry per line. Each entry is either a bare input ' +
          'path (output auto-named as <basename>_fixed.svg in the same directory) or an ' +
          'input/output PAIR separated by a tab or whitespace. Lines starting with # ' +
          'are comments. Empty lines are ignored.',
        examples: ['sbb-fix-viewbox --batch files.txt', 'sbb-fix-viewbox --batch files.txt --force']
      },
      fbf: {
        flags: [
          {
            flag: '--fbf-frame <N>',
            description: 'Pin frame N (1-based) of an FBF.SVG before computing the viewBox.'
          }
        ]
      },
      // WHY (TRDD-K315E61S): these rows are the codes measured on this tool; errors thrown into runCLI exit through getExitCode() (lib/cli-utils.cjs), so the old "2 = file not found" row was never true.
      exitCodes: [
        [0, 'Success — SVG was fixed (with --batch: every file was fixed)'],
        [1, 'Runtime error; with --batch, one or more files failed (all files are still tried)'],
        [10, 'Invalid argument: unknown option, or input path outside the allowed dirs'],
        [20, 'Input file not found']
      ],
      notes:
        'Auto-repair rules: missing viewBox is set to the full visual bbox; missing ' +
        'width/height are derived from the viewBox; preserveAspectRatio is left ' +
        'untouched. Existing viewBox/width/height are preserved unless --force is given.'
    })
  );
}

/**
 * Parse command-line arguments.
 * @param {string[]} argv - The process.argv array
 * @returns {{ input: string | null, output: string | null, autoOpen: boolean, force: boolean, overwrite: boolean, batch: string | null, quiet: boolean, verbose: boolean, fbfFrame: number | null }}
 */
function parseArgs(argv) {
  const args = consumeBackendFlags(argv.slice(2));

  // Check for --help
  if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
    printHelp();
    process.exit(0);
  }

  const positional = [];
  let autoOpen = false;
  let force = false;
  let overwrite = false;
  let batch = null;
  let quiet = false;
  let verbose = false;
  let fbfFrame = null;

  for (let i = 0; i < args.length; i++) {
    // WHY: TypeScript doesn't know args[i] is safe within bounds of for loop
    const arg = args[i];
    if (!arg) continue; // Type guard for TypeScript

    if (arg === '--auto-open') {
      autoOpen = true;
    } else if (arg === '--force') {
      force = true;
    } else if (arg === '--overwrite') {
      overwrite = true;
    } else if (arg === '--quiet') {
      // WHY: Quiet mode for scripting - only outputs essential info (output file path)
      quiet = true;
    } else if (arg === '--verbose') {
      // WHY: Verbose mode for debugging - shows detailed progress information
      verbose = true;
    } else if ((arg === '--batch' || arg === '--fbf-frame') && isMissingFlagValue(args[i + 1])) {
      // WHY (TRDD-KQNXEFDV): a value flag must not take the next flag as its value
      // (--batch --quiet used to read a batch file named "--quiet").
      throw new ValidationError(`Missing value for flag: ${arg}`);
    } else if (arg === '--batch' && i + 1 < args.length) {
      // WHY: args[++i] is string | undefined, convert to string | null for return type consistency
      batch = args[++i] ?? null;
    } else if (arg === '--fbf-frame' && i + 1 < args.length) {
      // WHY: Pin a specific frame of an FBF.SVG (svg2fbf format) before
      // fixing the viewBox so the result describes that single frame
      // rather than the union of all PROSKENION targets.
      const raw = args[++i];
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1) {
        throw new ValidationError(
          `--fbf-frame must be a positive integer (1-based frame number), got: ${raw}`
        );
      }
      fbfFrame = n;
    } else if (arg === '--help' || arg === '-h') {
      printHelp();
      process.exit(0);
    } else if (arg === '--version' || arg === '-v') {
      printVersion('sbb-fix-viewbox');
      process.exit(0);
    } else if (!arg.startsWith('-')) {
      positional.push(arg);
    } else {
      throw new ValidationError(`Unknown option: ${arg}`);
    }
  }

  // Validate batch vs single mode
  if (batch && positional.length > 0) {
    throw new ValidationError('Cannot use both --batch and input file argument');
  }

  // WHY: --fbf-frame N pins one specific frame, which only makes sense
  // for a single FBF.SVG input. In batch mode every file would be forced
  // to be FBF, which is almost never the intent — fail loud instead.
  if (batch && fbfFrame !== null) {
    throw new ValidationError('Cannot use --fbf-frame with --batch (single-file mode only)');
  }

  // Validate required arguments
  if (!batch && positional.length < 1) {
    printHelp();
    process.exit(1);
  }

  const input = positional[0] || null;
  // SECURITY: Default to _fixed.svg suffix to preserve original
  // Only overwrite if explicitly requested with --overwrite flag
  let output = null;
  if (input) {
    if (overwrite) {
      output = input;
    } else if (positional[1] !== undefined) {
      // WHY: positional[1] is string | undefined, convert to string | null for consistency
      output = positional[1];
    } else {
      output = input.replace(/\.svg$/i, '') + '_fixed.svg';
    }
  }

  return { input, output, autoOpen, force, overwrite, batch, quiet, verbose, fbfFrame };
}

/**
 * Read and parse batch file list.
 * Returns array of { input, output } objects.
 *
 * Batch file format supports two formats:
 * 1. Input only (output auto-generated): input.svg
 * 2. Input/output pair (tab or space separated): input.svg output.svg
 *
 * Lines starting with # are comments and are ignored.
 * @param {string} batchFilePath - Path to the batch file
 * @returns {Array<{ input: string, output: string }>}
 */
function readBatchFile(batchFilePath) {
  // SECURITY: Validate batch file
  const safeBatchPath = validateFilePath(batchFilePath, {
    requiredExtensions: ['.txt'],
    mustExist: true
  });

  const content = fs.readFileSync(safeBatchPath, 'utf-8');
  const lines = content
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));

  if (lines.length === 0) {
    throw new ValidationError(`Batch file is empty: ${safeBatchPath}`);
  }

  // Parse each line into { input, output } pairs
  const filePairs = lines.map((line, index) => {
    // Split by tab first (more reliable for paths with spaces), then by space
    // Try tab-separated first
    let parts = line
      .split('\t')
      .map((p) => p.trim())
      .filter((p) => p.length > 0);

    // If only one part after tab split, try space-separated
    // WHY: Handle space-separated format for input.svg output.svg pairs
    // REGEX FIX: Improved to handle paths with spaces better
    // Be careful: paths might contain spaces, so only split on multiple spaces
    // or when it's clear there are two .svg files
    if (parts.length === 1) {
      // Look for pattern: something.svg something.svg (two SVG files)
      // Match: (anything ending in .svg) + (whitespace) + (anything ending in .svg)
      const svgMatch = line.match(/^(.+\.svg)\s+(.+\.svg)$/i);
      // WHY: svgMatch[1] and svgMatch[2] are guaranteed to exist when svgMatch is non-null
      // because the regex has exactly 2 capturing groups, but TypeScript doesn't know that
      if (svgMatch && svgMatch[1] && svgMatch[2]) {
        parts = [svgMatch[1].trim(), svgMatch[2].trim()];
      }
    }

    // SECURITY: Validate each path for shell metacharacters
    parts.forEach((part) => {
      if (SHELL_METACHARACTERS.test(part)) {
        throw new ValidationError(
          `Invalid file path at line ${index + 1} in batch file: contains shell metacharacters`
        );
      }
    });

    if (parts.length === 0) {
      throw new ValidationError(`Empty line at line ${index + 1} in batch file`);
    }

    // WHY: After parts.length check, parts[0] is guaranteed to exist, but TypeScript
    // doesn't infer this from the length check. Cast to string for type safety.
    const inputFile = /** @type {string} */ (parts[0]);

    // If output is specified, use it; otherwise auto-generate
    /** @type {string} */
    let outputFile;
    if (parts.length >= 2) {
      // WHY: After parts.length >= 2 check, parts[1] is guaranteed to exist, but TypeScript
      // doesn't infer this from the length check. Cast to string for type safety.
      outputFile = /** @type {string} */ (parts[1]);
    } else {
      // Auto-generate output: <input>_fixed.svg in same directory
      // WHY: Check for collisions when auto-generating output filenames
      // Prevents accidental overwrites in batch processing
      const baseName = path.basename(inputFile, path.extname(inputFile));
      const dirName = path.dirname(inputFile);
      let candidate = path.join(dirName, `${baseName}_fixed.svg`);

      // Check for naming conflicts and add numeric suffix if needed
      let counter = 1;
      while (fs.existsSync(candidate)) {
        candidate = path.join(dirName, `${baseName}_fixed_${counter}.svg`);
        counter++;
      }
      outputFile = candidate;
    }

    return { input: inputFile, output: outputFile };
  });

  // WHY: Handle empty batch file entries after filtering
  // Empty files should fail early with a clear message
  if (filePairs.length === 0) {
    throw new ValidationError(`No valid entries found in batch file: ${safeBatchPath}`);
  }

  return filePairs;
}

/**
 * SECURITY: Secure Puppeteer browser launch options.
 * - headless: true - Run browser without visible UI (prevents UI-based attacks)
 * - --no-sandbox: Required for running in Docker/CI environments
 * - --disable-setuid-sandbox: Disable setuid sandbox (not needed in containerized envs)
 * - --disable-dev-shm-usage: Prevent /dev/shm memory issues in constrained environments
 * @type {{ headless: boolean, args: string[], protocolTimeout: number }}
 */
const PUPPETEER_OPTIONS = {
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  // WHY protocolTimeout: see config/timeouts.cjs (PROTOCOL_TIMEOUT_MS).
  // Default 30s for CDP RPC calls is too short under parallel test load.
  protocolTimeout: PROTOCOL_TIMEOUT_MS
};

/**
 * Fix an SVG file by computing and setting viewBox, width, and height attributes.
 * @param {string} inputPath - Path to the input SVG file
 * @param {string} outputPath - Path where the fixed SVG will be saved
 * @param {boolean} [autoOpen=false] - Whether to auto-open the fixed SVG in Chrome
 * @param {boolean} [force=false] - Whether to force regeneration of all attributes
 * @param {number|null} [fbfFrame=null] - 1-based FBF.SVG frame number to pin before fixing
 * @returns {Promise<void>}
 */
async function fixSvgFile(inputPath, outputPath, autoOpen = false, force = false, fbfFrame = null) {
  logVerbose(`Processing: ${inputPath}`);
  logVerbose(`Output target: ${outputPath}`);
  logVerbose(`Force mode: ${force}`);

  // SECURITY: Validate and sanitize input path
  const safePath = validateFilePath(inputPath, {
    requiredExtensions: ['.svg'],
    mustExist: true
  });
  logVerbose(`Validated input path: ${safePath}`);

  // SECURITY: Read SVG with validation (file-size limit is intentionally
  // Infinity so multi-hour FBF.SVG renders — millions of frames packed
  // into a single file — load without rejection).
  let svgContent = readSVGFileSafe(safePath);
  logVerbose(`Read SVG content: ${svgContent.length} bytes`);

  // FBF.SVG: pin a specific frame BEFORE sanitization so the helper
  // sees the original PROSKENION/animate structure as authored. The
  // pinned SVG is still a normal SVG, so sanitization and the rest of
  // the pipeline work unchanged.
  if (typeof fbfFrame === 'number' && fbfFrame >= 1) {
    const pinned = extractFbfFrame(svgContent, fbfFrame);
    svgContent = pinned.svg;
    logVerbose(
      `FBF: pinned frame ${pinned.frameNumber} (#${pinned.frameId}) of ${pinned.totalFrames}`
    );
  }

  // SECURITY: Sanitize SVG content (remove scripts, event handlers)
  const sanitizedSvg = sanitizeSVGContent(svgContent);
  logVerbose(`Sanitized SVG content: ${sanitizedSvg.length} bytes`);

  let browser = null;
  /** @type {import('puppeteer').Page | null} */
  let page = null;

  try {
    logVerbose('Launching headless browser...');
    browser = await launchOrConnect(PUPPETEER_OPTIONS);
    logVerbose('Browser launched successfully');
    page = await browser.newPage();

    // SECURITY: Set page timeout
    page.setDefaultTimeout(BROWSER_TIMEOUT_MS);
    page.setDefaultNavigationTimeout(BROWSER_TIMEOUT_MS);

    // Create HTML with sanitized SVG
    // NOTE: No CSP header - it breaks addScriptTag functionality
    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Fix SVG</title>
</head>
<body>
${sanitizedSvg}
</body>
</html>`;

    // WHY 'domcontentloaded': networkidle0 can hang indefinitely for SVGs with web fonts
    // or missing font references. domcontentloaded is sufficient - font rendering is
    // handled separately by waitForDocumentFonts() below.
    await page.setContent(html, {
      waitUntil: 'domcontentloaded',
      timeout: BROWSER_TIMEOUT_MS
    });

    // Load SvgVisualBBox library
    const libPath = path.join(__dirname, 'SvgVisualBBox.js');
    if (!fs.existsSync(libPath)) {
      throw new FileSystemError('SvgVisualBBox.js not found', { path: libPath });
    }
    await page.addScriptTag({ path: libPath });

    // Wait for fonts to load (with timeout)
    await page.evaluate(async (timeout) => {
      /* eslint-disable no-undef */
      if (window.SvgVisualBBox && window.SvgVisualBBox.waitForDocumentFonts) {
        await window.SvgVisualBBox.waitForDocumentFonts(document, timeout);
      }
      /* eslint-enable no-undef */
    }, FONT_TIMEOUT_MS);
    logVerbose('Fonts loaded, computing visual bbox...');

    // Run the fix inside the browser context
    const fixedSvgString = await page.evaluate(async (forceRegenerate) => {
      /* eslint-disable no-undef */
      const SvgVisualBBox = window.SvgVisualBBox;
      if (!SvgVisualBBox) {
        throw new Error('SvgVisualBBox not found on window. Did the script load?');
      }

      const svg = document.querySelector('svg');
      if (!svg) {
        throw new Error('No <svg> element found in the document.');
      }

      // 1) Compute full visual bbox of the root <svg> (unclipped)
      const both = await SvgVisualBBox.getSvgElementVisibleAndFullBBoxes(svg, {
        coarseFactor: 3,
        fineFactor: 24,
        useLayoutScale: true
      });

      if (!both.full) {
        throw new Error('Full drawing bbox is empty; nothing to fix.');
      }

      const full = both.full; // {x,y,width,height} in SVG user units

      // VIEWBOX ROUNDING (TRDD-HYW6HHP5; replaces the IDEMPOTENCY FIX of 2026-01-06)
      // WHY ROUND AT ALL: the pixel-based bbox detection has sub-pixel variations (~0.01-0.2
      // units) caused by text rendering differences when the viewBox changes. Unrounded,
      // repeated runs diverge: -0.0608 → -0.0679 → -0.0114 → -0.0375 (never converges).
      // WHY 0.5 AND NOT 0.1: rounding to 0.1 still oscillated at boundaries (e.g. 553.19↔553.25)
      // because the variations (~0.06) crossed the 0.1 boundary. The 0.5 grid absorbs them.
      // RULE 1, EDGES ARE ROUNDED OUTWARD: left/top are floored and right/bottom are ceiled to
      // the 0.5 grid, then width = right - left and height = bottom - top.
      // WHY: the old code floored x,y and ceiled width,height independently, so the right/bottom
      // edge (x + width) could fall short of the drawing and clip it: x 10.4 → 10 and
      // width 50.4 → 50.5 gave right 60.5 < 60.8.
      // RULE 2, HYSTERESIS UNDER --force: an edge of the old viewBox that lies on the 0.5 grid,
      // still covers the measured drawing, and is at most 0.5 outside the freshly rounded edge
      // is kept instead of the fresh edge.
      // WHY: the measured edge depends on the input viewBox, so an edge close to a grid line can
      // cross it from one run to the next (measured: top -0.0008 → +0.0050), and plain rounding
      // then flips between two values on every run. Keeping a still-covering old edge makes
      // repeated --force runs on their own output stop changing. It cannot clip: a kept edge
      // must cover the measured edge.
      const floorHalf = (/** @type {number} */ v) => Math.floor(v * 2) / 2;
      const ceilHalf = (/** @type {number} */ v) => Math.ceil(v * 2) / 2;
      const rawLeft = full.x;
      const rawTop = full.y;
      const rawRight = full.x + full.width;
      const rawBottom = full.y + full.height;
      let left = floorHalf(rawLeft);
      let top = floorHalf(rawTop);
      let right = ceilHalf(rawRight);
      let bottom = ceilHalf(rawBottom);
      // Read the old viewBox here: step 2 below removes it under --force.
      const oldViewBoxAttr = svg.getAttribute('viewBox');
      if (forceRegenerate && oldViewBoxAttr) {
        const nums = oldViewBoxAttr
          .trim()
          .split(/[\s,]+/)
          .map(Number);
        const [oldX = 0, oldY = 0, oldWidth = 0, oldHeight = 0] = nums;
        if (nums.length === 4 && nums.every(Number.isFinite) && oldWidth > 0 && oldHeight > 0) {
          const oldLeft = oldX;
          const oldTop = oldY;
          const oldRight = oldX + oldWidth;
          const oldBottom = oldY + oldHeight;
          const onGrid = (/** @type {number} */ v) => Number.isInteger(v * 2);
          if (onGrid(oldLeft) && oldLeft <= rawLeft && left - oldLeft <= 0.5) left = oldLeft;
          if (onGrid(oldTop) && oldTop <= rawTop && top - oldTop <= 0.5) top = oldTop;
          if (onGrid(oldRight) && oldRight >= rawRight && oldRight - right <= 0.5) {
            right = oldRight;
          }
          if (onGrid(oldBottom) && oldBottom >= rawBottom && oldBottom - bottom <= 0.5) {
            bottom = oldBottom;
          }
        }
      }
      full.x = left;
      full.y = top;
      full.width = right - left;
      full.height = bottom - top;

      // 2) FORCE MODE: Save original dimensions, then remove viewBox only
      // WHY: Force mode should regenerate viewBox from visual content
      // BUT preserve original width/height dimensions (important for percentage-based SVGs)
      // Bug fix 2026-01-05: Removing width="100%" height="100%" and replacing with
      // fixed pixel values caused 24-95% visual difference in output
      const originalWidth = forceRegenerate ? svg.getAttribute('width') : null;
      const originalHeight = forceRegenerate ? svg.getAttribute('height') : null;

      if (forceRegenerate) {
        // Only remove viewBox to regenerate it from visual content
        // DO NOT remove width/height - they define display size semantics
        svg.removeAttribute('viewBox');
      }

      // 3) Ensure viewBox
      // Define viewBox-like object type (not a full DOMRect, just coordinates)
      /** @type {{ x: number; y: number; width: number; height: number }} */
      let vb;
      const viewBoxBaseVal = svg.viewBox && svg.viewBox.baseVal;
      if (forceRegenerate || !viewBoxBaseVal || !viewBoxBaseVal.width || !viewBoxBaseVal.height) {
        // Force mode or no viewBox → set it to full drawing bbox
        svg.setAttribute('viewBox', `${full.x} ${full.y} ${full.width} ${full.height}`);
        vb = { x: full.x, y: full.y, width: full.width, height: full.height };
      } else {
        // If there *is* a viewBox already and not forcing, we won't change it here.
        vb = {
          x: viewBoxBaseVal.x,
          y: viewBoxBaseVal.y,
          width: viewBoxBaseVal.width,
          height: viewBoxBaseVal.height
        };
      }

      // 4) Ensure width/height attributes
      const widthAttr = svg.getAttribute('width');
      const heightAttr = svg.getAttribute('height');

      const hasWidth = !!widthAttr;
      const hasHeight = !!heightAttr;

      // We use the viewBox aspect ratio as the "truth"
      const vbAspect = vb.width > 0 && vb.height > 0 ? vb.width / vb.height : 1;

      let newWidth = widthAttr;
      let newHeight = heightAttr;
      // WHY (issue #10, TRDD-F8FJ8X9A): derive a missing dimension from the present one WITHOUT
      // parseFloat-ing it as pixels. parseFloat("100%") is 100 and parseFloat("10mm") is 10, so
      // width="100%" used to gain a fixed height="50", which breaks the responsive scaling a browser
      // gives a percentage SVG (it sizes the missing side from the viewBox aspect ratio).
      // - percentage → null: the missing dimension stays absent. A width % refers to the container
      //   width and a height % to the container height, so no ratio maps one onto the other.
      // - a known CSS length unit (mm, cm, in, pt, pc, q, em, ex, rem, ch, vw, vh, vmin, vmax) → the
      //   result keeps that unit: the aspect ratio is dimensionless, so 10mm at 2:1 is 5mm, and no
      //   unit-to-pixel table is needed.
      // - unitless or px → a unitless number, as before.
      // - not a parseable positive length, or an unknown unit (e.g. "10foo") → the previous
      //   viewBox-size fallback, never a copied invalid suffix.
      /**
       * @param {string} present - value of the dimension attribute that is present
       * @param {(value: number) => number} scale - maps the present value to the missing one
       *   (h * vbAspect or w / vbAspect, the same arithmetic as before, so results are unchanged)
       * @param {number} fallback - value used when `present` is not a parseable positive length
       * @returns {string | null} the missing dimension, or null to leave it absent
       */
      const deriveMissingDimension = (present, scale, fallback) => {
        if (present.includes('%')) {
          return null;
        }
        const match = /^\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z]*)\s*$/i.exec(present);
        const value = match && match[1] !== undefined ? parseFloat(match[1]) : NaN;
        const unit = match ? (match[2] ?? '').toLowerCase() : '';
        const knownUnit = /^(|px|mm|cm|in|pt|pc|q|em|ex|rem|ch|vw|vh|vmin|vmax)$/.test(unit);
        if (!match || !knownUnit || !isFinite(value) || value <= 0 || !(vbAspect > 0)) {
          return String(fallback);
        }
        return String(scale(value)) + (unit === 'px' ? '' : unit);
      };

      if (forceRegenerate) {
        // Force mode: PRESERVE percentage dimensions, REGENERATE fixed pixel dimensions
        // WHY: Percentage dimensions (100%, 50%) define display scaling behavior - must preserve
        // But fixed pixel dimensions (100, 200px) should match the regenerated viewBox
        // Bug fix 2026-01-05: Previously replaced ALL dimensions with fixed pixels,
        // which broke percentage-based SVGs that scale to fill containers
        const isPercentageWidth = originalWidth !== null && originalWidth.includes('%');
        const isPercentageHeight = originalHeight !== null && originalHeight.includes('%');

        if (isPercentageWidth || isPercentageHeight) {
          // PRESERVE percentage dimensions - they define scaling behavior
          newWidth = originalWidth;
          newHeight = originalHeight;
          // Missing dimension: derived only from a non-percentage value, else left absent (#10)
          if (newWidth === null && newHeight !== null) {
            newWidth = deriveMissingDimension(newHeight, (h) => h * vbAspect, vb.width || 1000);
          } else if (newWidth !== null && newHeight === null) {
            newHeight = deriveMissingDimension(newWidth, (w) => w / vbAspect, vb.height || 1000);
          }
        } else {
          // REGENERATE fixed pixel dimensions from viewBox
          newWidth = String(vb.width);
          newHeight = String(vb.height);
        }
      } else if (!hasWidth && !hasHeight) {
        // Neither width nor height set → use viewBox width/height as px
        newWidth = String(vb.width);
        newHeight = String(vb.height);
      } else if (!hasWidth && hasHeight) {
        // height given, width missing → derive width from aspect ratio (absent if height is a %)
        newWidth = deriveMissingDimension(heightAttr || '', (h) => h * vbAspect, vb.width || 1000);
      } else if (hasWidth && !hasHeight) {
        // width given, height missing → derive height from aspect ratio (absent if width is a %)
        newHeight = deriveMissingDimension(widthAttr || '', (w) => w / vbAspect, vb.height || 1000);
      } else {
        // both width and height exist: keep as-is (unless forcing)
      }

      if (newWidth) {
        svg.setAttribute('width', newWidth);
      }
      if (newHeight) {
        svg.setAttribute('height', newHeight);
      }

      // 5) Serialize the fixed <svg> back to string
      const serializer = new XMLSerializer();
      // In case the original file had extra stuff around the root, we just output the <svg> itself.
      /* eslint-enable no-undef */
      return serializer.serializeToString(svg);
    }, force);
    logVerbose(`Visual bbox computed, fixed SVG generated: ${fixedSvgString.length} bytes`);

    // SECURITY: Validate output path and write safely
    const safeOutPath = validateOutputPath(outputPath, {
      requiredExtensions: ['.svg']
    });
    logVerbose(`Writing fixed SVG to: ${safeOutPath}`);
    writeFileSafe(safeOutPath, fixedSvgString, 'utf8');

    // WHY: In quiet mode, only output the output file path (for scripting)
    // In normal/verbose mode, show success message
    if (MODULE_QUIET) {
      console.log(safeOutPath);
    } else {
      printSuccess(`Fixed SVG saved to: ${safeOutPath}`);
    }

    // Auto-open SVG in Chrome/Chromium if requested
    // CRITICAL: Must use Chrome/Chromium (other browsers have poor SVG support)
    if (autoOpen) {
      const absolutePath = path.resolve(safeOutPath);

      openInChrome(absolutePath)
        .then((result) => {
          if (result.success) {
            logSuccess(`Opened in Chrome: ${absolutePath}`);
          } else {
            // WHY: result.error is string | null, provide fallback for null case
            logWarning(result.error ?? 'Failed to open in Chrome');
            logInfo(`Please open manually in Chrome/Chromium: ${absolutePath}`);
          }
        })
        .catch((err) => {
          // WHY: err is of type 'unknown' in catch blocks - must use type guard
          const errorMessage = err instanceof Error ? err.message : String(err);
          logWarning(`Failed to auto-open: ${errorMessage}`);
          logInfo(`Please open manually in Chrome/Chromium: ${absolutePath}`);
        });
    }
  } finally {
    // SECURITY: Ensure browser is always cleaned up
    // WHY safeShutdown: closes if launched, disconnects if connected to
    // shared Chromium (prevents tests from killing the shared instance).
    if (browser) {
      try {
        await safeShutdown(browser, page || undefined);
      } catch {
        // Force kill if shutdown fails (only relevant in launch mode)
        // WHY: browser.process() can return null if the browser has already exited
        const browserProcess = browser.process();
        if (browserProcess) {
          browserProcess.kill('SIGKILL');
        }
      }
    }
  }
}

// -------- entry point --------

/**
 * Main entry point for the sbb-fix-viewbox CLI tool.
 * Parses arguments and processes SVG files in single or batch mode.
 * @returns {Promise<void>}
 */
async function main() {
  const { input, output, autoOpen, force, overwrite, batch, quiet, verbose, fbfFrame } = parseArgs(
    process.argv
  );

  // WHY: Set module-level flags for logging helpers to use
  MODULE_QUIET = quiet;
  MODULE_VERBOSE = verbose;

  // WHY: Display banner with tool name and version (respects quiet mode)
  printBanner('sbb-fix-viewbox', { quiet: quiet });

  // SECURITY: Warn when overwriting original file (always show for safety)
  if (overwrite && !batch) {
    logWarning('⚠️  --overwrite flag detected: Original viewBox information will be lost!');
    logWarning('   Original file will be overwritten. Press Ctrl+C to cancel...');
    // Give user 2 seconds to cancel
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }

  // BATCH MODE
  if (batch) {
    const filePairs = readBatchFile(batch);
    const results = [];

    logInfo(`Processing ${filePairs.length} file(s) in batch mode...\n`);
    logVerbose(`Batch file: ${batch}`);

    for (let i = 0; i < filePairs.length; i++) {
      // WHY: TypeScript doesn't know filePairs[i] is safe within bounds of for loop
      const filePair = filePairs[i];
      if (!filePair) continue; // Type guard for TypeScript
      const { input: inputFile, output: outputFile } = filePair;

      try {
        // WHY: Validate input file exists before attempting fix
        // Prevents cryptic Puppeteer errors when file is missing
        if (!fs.existsSync(inputFile)) {
          throw new ValidationError(`Input file not found: ${inputFile}`);
        }

        logInfo(`[${i + 1}/${filePairs.length}] Fixing: ${inputFile}`);
        logVerbose(`    Target: ${outputFile}`);
        logVerbose(`    Force mode: ${force}`);

        await fixSvgFile(inputFile, outputFile, false, force);

        results.push({
          input: inputFile,
          output: outputFile,
          success: true
        });

        // WHY: In quiet mode, only output essential info (output file path)
        if (MODULE_QUIET) {
          console.log(outputFile);
        } else {
          log(`  ✓ ${path.basename(outputFile)}`);
        }
      } catch (err) {
        // WHY: err is of type 'unknown' in catch blocks - must use type guard
        const errorMessage = err instanceof Error ? err.message : String(err);
        results.push({
          input: inputFile,
          output: outputFile,
          success: false,
          error: errorMessage
        });

        // WHY: Errors are always shown, even in quiet mode
        printError(`  ✗ Failed: ${inputFile}`);
        printError(`    ${errorMessage}`);
      }
    }

    // Print summary (not in quiet mode)
    log('');
    const successful = results.filter((r) => r.success).length;
    const failed = results.filter((r) => !r.success).length;

    if (failed === 0) {
      logSuccess(`Batch complete! ${successful}/${filePairs.length} files fixed successfully.`);
    } else {
      // WHY: Always show warnings about failures
      logWarning(`Batch complete with errors: ${successful} succeeded, ${failed} failed.`);
      // WHY (TRDD-HYW6HHP5): every file has been tried by now, so a script must be able
      // to tell that some failed; this used to exit 0 and only warn. exitCode, not
      // process.exit, so the output written above still drains (as sbb-chrome-extract).
      process.exitCode = 1;
    }

    return;
  }

  // SINGLE FILE MODE
  // WHY: TypeScript doesn't know input/output are guaranteed non-null in single file mode
  // (parseArgs validates that either batch is set OR positional[0] exists)
  if (!input || !output) {
    throw new Error('Internal error: input and output should be set in single file mode');
  }
  await fixSvgFile(input, output, autoOpen, force, fbfFrame);
}

// Run CLI only when invoked directly. When required by tests via
// in-process-cli helper, expose main() so it can be called without spawning
// a subprocess.
if (require.main === module) {
  runCLI(main);
}

// WHY bare main (not runCLI(main)): tests handle exit-code capture themselves.
module.exports = { main };
