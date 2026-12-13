#!/usr/bin/env node
/**
 * sbb-compare.cjs
 *
 * Compare two SVG files by rendering them to PNG and performing pixel-by-pixel comparison.
 * Returns difference percentage and generates a visual diff image.
 *
 * Part of the svg-bbox toolkit.
 */

// ═══════════════════════════════════════════════════════════════════════════
// TYPE DEFINITIONS (JSDoc)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * @typedef {import('puppeteer').Browser} Browser
 */

/**
 * @typedef {Object} ViewBoxInfo
 * @property {number} x - ViewBox x origin
 * @property {number} y - ViewBox y origin
 * @property {number} width - ViewBox width
 * @property {number} height - ViewBox height
 * @property {number} centerX - ViewBox center X coordinate
 * @property {number} centerY - ViewBox center Y coordinate
 */

/**
 * @typedef {Object} SVGAnalysis
 * @property {ViewBoxInfo|null} viewBox - ViewBox information
 * @property {number|null} width - Width attribute value
 * @property {number|null} height - Height attribute value
 * @property {{x: number, y: number}} origin - Origin point
 * @property {string|null} preserveAspectRatio - preserveAspectRatio attribute
 */

/**
 * @typedef {Object} ComparisonArgs
 * @property {string|null} file1 - First file path (SVG or PNG)
 * @property {string|null} file2 - Second file path (SVG or PNG)
 * @property {string|null} svg1 - Alias for file1 (backward compat)
 * @property {string|null} svg2 - Alias for file2 (backward compat)
 * @property {string|null} outDiff - Output diff PNG file path
 * @property {number} threshold - Pixel difference threshold (1-255)
 * @property {string} alignment - Alignment mode
 * @property {{x: number, y: number}|string|null} alignmentParam - Alignment parameter
 * @property {string} resolution - Resolution mode
 * @property {string} meetRule - Meet rule for scaling
 * @property {string} sliceRule - Slice rule for clipping
 * @property {boolean} json - Output as JSON
 * @property {boolean} verbose - Verbose output
 * @property {boolean} quiet - Minimal output mode
 * @property {string|null} batch - Batch file path
 * @property {boolean} addMissingViewbox - Force regenerate viewBox
 * @property {number} aspectRatioThreshold - Max aspect ratio difference
 * @property {number} scale - Resolution multiplier
 * @property {number} timeout - Browser operation timeout in milliseconds
 * @property {string|null} allowPaths - Comma-separated allowed directory paths
 * @property {boolean} trustedMode - Trust all file paths without CWD restriction
 * @property {boolean} [headless] - Alias for no-html
 * @property {boolean} [noHtml] - Do not open HTML report
 * @property {number|null} [fbfFrame] - 1-based FBF.SVG frame to pin on any FBF input (global)
 * @property {number|null} [fbfFrameA] - 1-based FBF.SVG frame to pin on side A only (overrides fbfFrame for side A)
 * @property {number|null} [fbfFrameB] - 1-based FBF.SVG frame to pin on side B only (overrides fbfFrame for side B)
 */

/**
 * @typedef {'svg'|'png'} FileType
 */

/**
 * @typedef {Object} PNGInfo
 * @property {number} width - PNG width in pixels
 * @property {number} height - PNG height in pixels
 * @property {number} aspectRatio - Width / height ratio
 */

/**
 * @typedef {Object} ComparisonResult
 * @property {string} svg1 - First SVG path
 * @property {string} svg2 - Second SVG path
 * @property {number} [totalPixels] - Total pixels compared
 * @property {number} [differentPixels] - Number of different pixels
 * @property {number} diffPercentage - Difference percentage: (differentPixels / totalPixels) * 100
 * @property {number} [threshold] - Threshold used
 * @property {string} [diffImage] - Path to diff image
 * @property {SVGAnalysis} [svgAnalysis1] - Analysis of first SVG
 * @property {SVGAnalysis} [svgAnalysis2] - Analysis of second SVG
 * @property {boolean} [aspectRatioMismatch] - Whether aspect ratios mismatched
 * @property {string} [error] - Error message if failed
 * @property {boolean} [failed] - Whether comparison failed
 */

/**
 * One input pinned to an FBF frame (TRDD-HYW6HHP5).
 * @typedef {Object} PinnedSide
 * @property {string} contentPath - Pinned temp file: the content the HTML report embeds
 * @property {string} sourcePath - Original input: the report's link, date and file name
 * @property {string} frame - Frame shown next to the name, e.g. "frame 2/#FRAME00002"
 * @property {string} nameTag - Added to the report file name, e.g. "_frame2"
 */

/**
 * Pinned-frame state of one comparison, owned by the caller of
 * performFileComparison so the temp files can outlive the HTML report.
 * @typedef {Object} PinContext
 * @property {string[]} tempFiles - Pinned temp files still to delete
 * @property {PinnedSide} [side1] - Set when input 1 was pinned
 * @property {PinnedSide} [side2] - Set when input 2 was pinned
 */

/**
 * @typedef {Object} ImageCompareResult
 * @property {number} totalPixels - Total pixels in the image
 * @property {number} differentPixels - Number of different pixels
 * @property {string} diffPercentage - Difference percentage as string from toFixed(2), e.g. "0.00" or "12.34"
 */

/**
 * @typedef {Object} AspectRatioInfo
 * @property {number|null} ratio - The calculated aspect ratio
 * @property {string} source - Where the ratio came from
 * @property {boolean} needsRegeneration - Whether viewBox needs regeneration
 * @property {string} [reason] - Reason for regeneration
 */

/**
 * @typedef {Object} RenderParams
 * @property {{offsetX: number, offsetY: number, width: number, height: number}} svg1 - SVG1 params
 * @property {{offsetX: number, offsetY: number, width: number, height: number}} svg2 - SVG2 params
 * @property {number} canvasWidth - Canvas width
 * @property {number} canvasHeight - Canvas height
 */

/**
 * @typedef {Object} SVGPair
 * @property {string} svg1 - First SVG path
 * @property {string} svg2 - Second SVG path
 */

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { getVersion } = require('./version.cjs');
const {
  BROWSER_TIMEOUT_MS,
  FONT_TIMEOUT_MS,
  PROTOCOL_TIMEOUT_MS
} = require('./config/timeouts.cjs');
// WHY launchOrConnect/safeShutdown: see lib/puppeteer-utils.cjs.
const { launchOrConnect, safeShutdown } = require('./lib/puppeteer-utils.cjs');
const { typedFlags } = require('./lib/browser-backend.cjs');

const execFilePromise = promisify(execFile);

// SECURITY: Import security utilities
const {
  validateFilePath,
  validateOutputPath,
  readSVGFileSafe,
  sanitizeSVGContent,
  writeFileSafe,
  SVGBBoxError,
  ValidationError
} = require('./lib/security-utils.cjs');

const {
  runCLI,
  printSuccess,
  printInfo,
  printWarning,
  printBanner
} = require('./lib/cli-utils.cjs');

// Import EXIT_CODES for distinct exit codes (0=success, 1=differ, 2=error)
const { EXIT_CODES } = require('./lib/security-utils.cjs');

// ═══════════════════════════════════════════════════════════════════════════
// MODULE-LEVEL STATE FOR PATH VALIDATION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * WHY: Module-level variable for allowed directories
 * This is set by main() based on --allow-paths and --trusted-mode flags
 * Used by validation functions throughout the module
 * @type {string[]|null}
 */
let MODULE_ALLOWED_DIRS = null;

/**
 * WHY: Module-level variable for trusted mode
 * When true, all path security restrictions are disabled
 * @type {boolean}
 */
let MODULE_TRUSTED_MODE = false;

/**
 * WHY: Module-level variable for custom timeout
 * This is set by main() based on --timeout flag
 * Used by browser operations throughout the module
 * @type {number}
 */
let MODULE_TIMEOUT_MS = BROWSER_TIMEOUT_MS;

/**
 * Get the allowed directories for path validation
 * @returns {string[]|null} Array of allowed directories, or null for trusted mode
 */
function getAllowedDirs() {
  // WHY: If trusted mode, return null to skip all directory checks
  if (MODULE_TRUSTED_MODE) {
    return null;
  }
  // WHY: If allow-paths is set, use the configured dirs
  // Otherwise fall back to just CWD
  return MODULE_ALLOWED_DIRS || [process.cwd()];
}

/**
 * Get the configured timeout for browser operations
 * @returns {number} Timeout in milliseconds
 */
function getTimeoutMs() {
  return MODULE_TIMEOUT_MS;
}

// ═══════════════════════════════════════════════════════════════════════════
// HELP TEXT
// ═══════════════════════════════════════════════════════════════════════════

// Help and version output is rendered by the unified help formatter via
// createModeArgParser (see lib/cli-utils.cjs + lib/help-formatter.cjs).
// The previous _printHelp() / _printVersion() locals were dead code after
// that refactor and have been removed.

// ═══════════════════════════════════════════════════════════════════════════
// ARGUMENT PARSING
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Parse command line arguments
 * @param {string[]} argv - Command line arguments
 * @returns {ComparisonArgs} Parsed arguments
 */
function parseArgs(argv) {
  const { createModeArgParser, parseFrameNumberFlag } = require('./lib/cli-utils.cjs');

  // Create the mode-aware parser with flag-based mode triggers
  const parser = createModeArgParser({
    name: 'sbb-compare',
    description: 'Compare two image files visually (SVG and/or PNG, supports FBF.SVG)',
    tagline:
      'Pixel-diff any pair of images: SVG-vs-SVG, SVG-vs-PNG, PNG-vs-PNG, FBF.SVG-vs-anything.',
    longDescription:
      'Renders both inputs to bitmaps with headless Chromium and computes the per-pixel ' +
      'difference. Either side can be an SVG, a PNG, or an FBF.SVG (Frame-By-Frame SVG ' +
      'from svg2fbf). The HTML report is opened in your default browser by default; pass ' +
      '--no-html for headless / CI use. Defaults are tuned for high-fidelity SVG diffing ' +
      '(4× rendering scale, threshold 1) — the advanced section below is for power users.',
    defaultMode: 'normal',
    modeFlags: {
      '--batch': { mode: 'batch', consumesValue: true, valueTarget: 'batchFile' }
    },
    examples: [
      {
        title: 'Compare two SVGs (HTML diff opens in browser):',
        command: 'sbb-compare design.svg reference.svg'
      },
      {
        title: 'Compare an SVG against a PNG reference:',
        command: 'sbb-compare logo.svg logo-reference.png'
      },
      {
        title: 'Compare two PNG screenshots:',
        command: 'sbb-compare actual.png expected.png'
      },
      {
        title: 'Headless run for CI (machine-readable, no browser):',
        command: 'sbb-compare a.svg b.svg --no-html --json --quiet'
      },
      {
        title: 'Pin frame 7 of an FBF.SVG and diff against a static SVG:',
        command: 'sbb-compare animation.fbf.svg keyframe.svg --fbf-frame-a 7'
      },
      {
        title: 'Diff frame 3 of one FBF.SVG against frame 12 of another:',
        command: 'sbb-compare in.fbf.svg out.fbf.svg --fbf-frame-a 3 --fbf-frame-b 12'
      },
      {
        title: 'Save the diff image and tighten the threshold:',
        command: 'sbb-compare a.svg b.svg --out-diff diff.png --threshold 5'
      },
      {
        title: 'Batch-compare a list of pairs from a text file:',
        command: 'sbb-compare --batch pairs.txt --no-html --json'
      }
    ],
    globalFlags: [
      // -------- Output & reporting (basic) --------
      {
        name: 'json',
        type: 'boolean',
        description:
          'Emit machine-readable JSON to stdout instead of human-readable text. ' +
          'Use this in CI or when piping to other tools.'
      },
      {
        name: 'quiet',
        type: 'boolean',
        description:
          'Minimal output — print only the diff percentage. Implies --no-html so ' +
          'no browser window is opened.'
      },
      {
        name: 'no-html',
        type: 'boolean',
        description:
          'Generate the HTML report on disk but do NOT open it in a browser. ' +
          'Use for CI, headless servers, or piping the JSON output.'
      },
      {
        name: 'headless',
        type: 'boolean',
        description: 'Alias for --no-html (kept for backwards compatibility).'
      },
      {
        name: 'out-diff',
        type: 'string',
        valueLabel: '<path>',
        description:
          'Write the per-pixel difference PNG to <path>. Useful for archiving the ' +
          'diff alongside CI artefacts.'
      },
      {
        name: 'verbose',
        type: 'boolean',
        description: 'Show detailed progress information (rendering steps, timings).'
      },

      // -------- Rendering & comparison tuning (advanced) --------
      {
        name: 'threshold',
        type: 'number',
        valueLabel: '<1-255>',
        default: 1,
        description:
          'Per-channel pixel difference threshold. 1 is the strictest setting that ' +
          'still ignores rounding noise; raise it to absorb anti-aliasing differences ' +
          'between Chromium versions or fonts.',
        advanced: true
      },
      {
        name: 'alignment',
        type: 'string',
        valueLabel: '<mode>',
        default: 'origin',
        description:
          'How the two images are aligned before diffing. Modes: origin (top-left), ' +
          'viewbox-topleft, viewbox-center, object:<ID> (centre on element ID), or ' +
          'custom:<x>,<y> (explicit pixel offset).',
        advanced: true
      },
      {
        name: 'resolution',
        type: 'string',
        valueLabel: '<mode>',
        default: 'viewbox',
        description:
          'How rendering resolution is chosen. Modes: nominal (use width/height), ' +
          'viewbox (default), full (use union of bboxes), scale (--scale multiplier), ' +
          'stretch (force same size), clip (slice to common box).',
        advanced: true
      },
      {
        name: 'meet-rule',
        type: 'string',
        valueLabel: '<rule>',
        default: 'xMidYMid',
        description: 'preserveAspectRatio "meet" rule used when resolution=scale.',
        advanced: true
      },
      {
        name: 'slice-rule',
        type: 'string',
        valueLabel: '<rule>',
        default: 'xMidYMid',
        description: 'preserveAspectRatio "slice" rule used when resolution=clip.',
        advanced: true
      },
      {
        name: 'add-missing-viewbox',
        type: 'boolean',
        description:
          'Force-regenerate a viewBox for any SVG that is missing one (computed from ' +
          'the visual bbox). Without this, SVGs without a viewBox render at 300×150.',
        advanced: true
      },
      {
        name: 'aspect-ratio-threshold',
        type: 'number',
        valueLabel: '<0-1>',
        default: 0.001,
        description:
          'Maximum allowed aspect-ratio mismatch between inputs (0–1). Below this the ' +
          'images are treated as compatible; above it the comparison fails fast.',
        advanced: true
      },
      {
        name: 'scale',
        type: 'number',
        valueLabel: '<N>',
        default: 4,
        description:
          'Resolution multiplier for rendering. The default 4× catches sub-pixel ' +
          'differences invisible at nominal size — a flower and a planet may look ' +
          'identical at 1024 px but completely different at 4096 px.',
        advanced: true
      },
      {
        name: 'timeout',
        type: 'number',
        valueLabel: '<ms>',
        default: 30000,
        description: 'Browser operation timeout in milliseconds.',
        advanced: true
      },

      // -------- Security (advanced) --------
      {
        name: 'allow-paths',
        type: 'string',
        valueLabel: '<paths>',
        description:
          'Comma-separated list of additional directories outside the CWD that may be ' +
          'read or written. Use sparingly.',
        advanced: true
      },
      {
        name: 'trusted-mode',
        type: 'boolean',
        description:
          'Disable CWD-restriction entirely and trust every file path passed in. ' +
          'WARNING: only use with input you fully control.',
        advanced: true
      },

      // -------- FBF.SVG (basic — directly user-facing) --------
      // WHY type string (TRDD-HYW6HHP5): parseArgs parses these with
      // parseFrameNumberFlag; type number would let parseFloat read "7,23" as 7.
      {
        name: 'fbf-frame',
        type: 'string',
        valueLabel: '<N>',
        description:
          'Pin frame N (1-based) on any input that is an FBF.SVG. One positive integer; ' +
          'lists and ranges are rejected. See the FBF.SVG section below for details.'
      },
      {
        name: 'fbf-frame-a',
        type: 'string',
        valueLabel: '<N>',
        description: 'Pin frame N on the FIRST input only (overrides --fbf-frame for side A).'
      },
      {
        name: 'fbf-frame-b',
        type: 'string',
        valueLabel: '<N>',
        description: 'Pin frame N on the SECOND input only (overrides --fbf-frame for side B).'
      }
    ],
    modes: {
      normal: {
        description: 'Compare two image files (SVG, PNG, or FBF.SVG)',
        positional: [
          {
            name: 'file-a',
            required: true,
            description: 'First image (SVG, PNG, or FBF.SVG)'
          },
          {
            name: 'file-b',
            required: true,
            description: 'Second image (SVG, PNG, or FBF.SVG)'
          }
        ]
      },
      batch: {
        description: 'Compare multiple file pairs from a text file (--batch <list.txt>)',
        positional: []
      }
    },
    batch: {
      flag: '--batch',
      argLabel: '<list.txt>',
      formatBody:
        'Compare many image pairs in one run. <list.txt> is a UTF-8 text file with ' +
        'one PAIR per line: the two paths separated by a single tab character. ' +
        'Lines starting with # are comments. Empty lines are ignored. Both relative ' +
        'paths (resolved from CWD) and absolute paths are accepted.',
      examples: [
        'sbb-compare --batch pairs.txt',
        'sbb-compare --batch pairs.txt --no-html --json --quiet'
      ]
    },
    fbf: {
      flags: [
        {
          flag: '--fbf-frame <N>',
          description:
            'Pin frame N (1-based) on any input that is an FBF.SVG. N is one positive ' +
            'integer for all three flags; lists and ranges are rejected.'
        },
        {
          flag: '--fbf-frame-a <N>',
          description: 'Pin frame N on the FIRST input only (overrides --fbf-frame for side A).'
        },
        {
          flag: '--fbf-frame-b <N>',
          description: 'Pin frame N on the SECOND input only (overrides --fbf-frame for side B).'
        }
      ]
    },
    // WHY (TRDD-D4UTV1G9): 1 is reserved for "images differ"; every error exits 2
    // (see the require.main wrapper at the bottom of this file).
    exitCodes: [
      [
        0,
        'Images identical (0% difference). With --batch: no pair failed (pairs that ' +
          'only differ are not failures); per-pair results are in the JSON.'
      ],
      [1, 'Images differ (>0% difference).'],
      [
        2,
        'An error occurred: invalid arguments, file not found, invalid --batch file, ' +
          'comparison failure. With --batch: at least one pair failed (every pair is ' +
          'still processed; failed pairs are marked in the JSON).'
      ]
    ],
    notes:
      'Supported input combinations: SVG×SVG, SVG×PNG, PNG×SVG, PNG×PNG, FBF.SVG×anything ' +
      'with the matching --fbf-frame[-a/-b] flag. The HTML report is written next to the ' +
      'first input by default; use --out-diff to also save the difference PNG.'
  });

  // Parse the arguments
  const result = parser(argv);

  // WHY (TRDD-HYW6HHP5): the --fbf-frame flags are strings parsed by
  // parseFrameNumberFlag. As numbers they went through parseFloat, so "7,23" pinned
  // frame 7, "1-30" frame 1 and "2abc" frame 2 without a word.
  /**
   * @param {string} name - Flag name without the leading dashes
   * @returns {number|null}
   */
  const frameFlag = (name) =>
    result.flags[name] === undefined ? null : parseFrameNumberFlag(result.flags[name], `--${name}`);

  // Map parser output to the expected legacy format for backward compatibility
  /** @type {ComparisonArgs} */
  const args = {
    // Primary file properties (support both SVG and PNG)
    file1: result.positional[0] || null,
    file2: result.positional[1] || null,
    // Backward compatibility aliases
    svg1: result.positional[0] || null,
    svg2: result.positional[1] || null,
    outDiff: result.flags['out-diff'] || null,
    threshold: result.flags.threshold || 1,
    alignment: 'origin', // Will be set below after parsing
    /** @type {{x: number, y: number}|string|null} */
    alignmentParam: null, // Will be set below after parsing
    resolution: result.flags.resolution || 'viewbox',
    meetRule: result.flags['meet-rule'] || 'xMidYMid',
    sliceRule: result.flags['slice-rule'] || 'xMidYMid',
    json: result.flags.json || false,
    verbose: result.flags.verbose || false,
    batch: result.flags.batchFile || null,
    addMissingViewbox: result.flags['add-missing-viewbox'] || false,
    aspectRatioThreshold: result.flags['aspect-ratio-threshold'] || 0.001,
    // CRITICAL: Default scale of 4x for detailed SVG comparison
    // SVGs are extremely detailed - differences hidden at low resolution become visible at 4x
    // A flower and a planet may look identical at 1024px but completely different at 4096px
    scale: result.flags.scale || 4,
    // WHY: Configurable timeout for complex SVGs that take longer to render
    timeout: result.flags.timeout || 30000,
    // WHY: Quiet mode for scripting - only outputs diff percentage
    quiet: result.flags.quiet || false,
    // WHY: Security feature - allow specific paths outside CWD
    allowPaths: result.flags['allow-paths'] || null,
    // WHY: Trusted mode disables path restrictions (use with caution)
    trustedMode: result.flags['trusted-mode'] || false,
    headless: result.flags.headless || false,
    noHtml: result.flags['no-html'] || false,
    // WHY: FBF.SVG (svg2fbf) frame pinning; null means the flag was not given for
    // that scope. Parsed here, before any browser starts, so a bad value exits 2.
    fbfFrame: frameFlag('fbf-frame'),
    fbfFrameA: frameFlag('fbf-frame-a'),
    fbfFrameB: frameFlag('fbf-frame-b')
  };

  // Validate threshold range (1-255)
  if (args.threshold < 1 || args.threshold > 255) {
    throw new Error('--threshold must be between 1 and 255');
  }

  // Validate aspectRatioThreshold range (0-1)
  if (args.aspectRatioThreshold < 0 || args.aspectRatioThreshold > 1) {
    throw new Error('--aspect-ratio-threshold must be between 0 and 1');
  }

  // Parse alignment flag (handle object:ID and custom:x,y syntax)
  const alignValue = result.flags.alignment || 'origin';
  if (alignValue.startsWith('object:')) {
    args.alignment = 'object';
    args.alignmentParam = alignValue.substring(7);
    if (!args.alignmentParam) {
      throw new Error('--alignment object: requires an ID (e.g., object:myElementId)');
    }
  } else if (alignValue.startsWith('custom:')) {
    args.alignment = 'custom';
    const coordStr = alignValue.substring(7);
    const coords = coordStr.split(',');
    if (coords.length !== 2) {
      throw new Error('--alignment custom: requires x,y coordinates (e.g., custom:100,200)');
    }
    const x = parseFloat(coords[0]);
    const y = parseFloat(coords[1]);
    if (!isFinite(x) || !isFinite(y)) {
      throw new Error('--alignment custom: coordinates must be valid numbers');
    }
    args.alignmentParam = { x, y };
  } else {
    args.alignment = alignValue;
  }

  // Set default output diff file (only for non-batch mode)
  if (!args.batch && !args.outDiff && args.svg1 && args.svg2) {
    const base1 = path.basename(args.svg1, path.extname(args.svg1));
    const base2 = path.basename(args.svg2, path.extname(args.svg2));
    args.outDiff = `${base1}_vs_${base2}_diff.png`;
  }

  return args;
}

// ═══════════════════════════════════════════════════════════════════════════
// BATCH FILE PROCESSING
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Read and parse batch comparison file (tab-separated: svg1\tsvg2)
 * Returns array of {svg1, svg2} pairs
 * @param {string} batchFilePath - Path to the batch file
 * @returns {SVGPair[]} Array of SVG pairs
 */
function readBatchFile(batchFilePath) {
  // SECURITY: Validate batch file path with module-level allowed dirs
  const safeBatchPath = validateFilePath(batchFilePath, {
    allowedDirs: getAllowedDirs(),
    requiredExtensions: ['.txt'],
    mustExist: true
  });

  const content = fs.readFileSync(safeBatchPath, 'utf-8');
  const lines = content.split('\n').filter((line) => line.trim() && !line.trim().startsWith('#'));

  /** @type {SVGPair[]} */
  const pairs = [];
  for (let i = 0; i < lines.length; i++) {
    const lineRaw = lines[i];
    // Type guard: lines[i] cannot be undefined due to loop condition
    if (lineRaw === undefined) continue;
    const line = lineRaw.trim();
    const parts = line.split('\t');

    if (parts.length !== 2) {
      throw new ValidationError(
        `Invalid batch file format at line ${i + 1}: expected 2 tab-separated columns, got ${parts.length}. ` +
          'Format: svg1_path.svg<TAB>svg2_path.svg'
      );
    }

    const part0 = parts[0];
    const part1 = parts[1];
    // Type guard: parts[0] and parts[1] exist since length === 2
    if (part0 === undefined || part1 === undefined) continue;
    const svg1 = part0.trim();
    const svg2 = part1.trim();

    if (!svg1 || !svg2) {
      throw new ValidationError(`Invalid batch file format at line ${i + 1}: empty SVG path`);
    }

    pairs.push({ svg1, svg2 });
  }

  if (pairs.length === 0) {
    throw new ValidationError('Batch file is empty or contains no valid comparison pairs');
  }

  return pairs;
}

// ═══════════════════════════════════════════════════════════════════════════
// SVG ANALYSIS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Analyze an SVG file to extract viewBox, dimensions, and other attributes
 * @param {string} svgPath - Path to the SVG file
 * @param {Browser} browser - Puppeteer browser instance
 * @returns {Promise<SVGAnalysis|null>} Analysis result or null if SVG not found
 */
async function analyzeSvg(svgPath, browser) {
  // SECURITY: Read and sanitize SVG with module-level allowed dirs
  const safePath = validateFilePath(svgPath, {
    allowedDirs: getAllowedDirs(),
    requiredExtensions: ['.svg'],
    mustExist: true
  });
  // WHY pass allowedDirs (TRDD-BUF8WL6K): readSVGFileSafe re-validates the path; without
  // the same dirs it falls back to CWD only and rejects files --allow-paths permitted.
  // getAllowedDirs() returns null in --trusted-mode, which skips the check on purpose.
  const svgContent = readSVGFileSafe(safePath, { allowedDirs: getAllowedDirs() });
  const sanitizedSvg = sanitizeSVGContent(svgContent);

  const page = await browser.newPage();

  // SECURITY: Set page timeout (uses configurable timeout from --timeout flag)
  page.setDefaultTimeout(getTimeoutMs());

  await page.setContent(`
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { margin: 0; padding: 0; }
        svg { display: block; }
      </style>
    </head>
    <body>
      ${sanitizedSvg}
    </body>
    </html>
  `);

  const analysis = await page.evaluate(() => {
    // eslint-disable-next-line no-undef
    const svg = document.querySelector('svg');
    if (!svg) {
      return null;
    }

    /** @type {{x: number, y: number, width: number, height: number, centerX: number, centerY: number}|null} */
    let viewBox = null;
    /** @type {number|null} */
    let width = null;
    /** @type {number|null} */
    let height = null;
    /** @type {string|null} */
    let preserveAspectRatio = null;

    // Get viewBox
    // SAFETY: Use optional chaining in case svg.viewBox is null/undefined
    const vb = svg.viewBox?.baseVal;
    if (vb && vb.width && vb.height) {
      viewBox = {
        x: vb.x,
        y: vb.y,
        width: vb.width,
        height: vb.height,
        centerX: vb.x + vb.width / 2,
        centerY: vb.y + vb.height / 2
      };
    }

    // Get width/height attributes
    // CRITICAL FIX: Ignore percentage values (width="100%")
    // parseFloat("100%") = 100, which is wrong - we need absolute pixel values
    const widthAttr = svg.getAttribute('width');
    const heightAttr = svg.getAttribute('height');
    if (widthAttr && !widthAttr.includes('%')) {
      width = parseFloat(widthAttr);
    }
    if (heightAttr && !heightAttr.includes('%')) {
      height = parseFloat(heightAttr);
    }

    // Get preserveAspectRatio attribute
    const preserveAspectRatioAttr = svg.getAttribute('preserveAspectRatio');
    if (preserveAspectRatioAttr) {
      preserveAspectRatio = preserveAspectRatioAttr;
    }

    return {
      viewBox,
      width,
      height,
      origin: { x: 0, y: 0 },
      preserveAspectRatio
    };
  });

  await page.close();
  return analysis;
}

/**
 * Get bounding box center coordinates for a specific object in an SVG
 * @param {string} svgPath - Path to the SVG file
 * @param {string} objectId - ID of the element to get bbox for
 * @param {Browser} browser - Puppeteer browser instance
 * @returns {Promise<{x: number, y: number}|null>} Center coordinates or null
 */
async function getObjectBBox(svgPath, objectId, browser) {
  // SECURITY: Read and sanitize SVG with module-level allowed dirs
  const safePath = validateFilePath(svgPath, {
    allowedDirs: getAllowedDirs(),
    requiredExtensions: ['.svg'],
    mustExist: true
  });
  const svgContent = readSVGFileSafe(safePath, { allowedDirs: getAllowedDirs() });
  const sanitizedSvg = sanitizeSVGContent(svgContent);

  const page = await browser.newPage();

  // SECURITY: Set page timeout (uses configurable timeout from --timeout flag)
  page.setDefaultTimeout(getTimeoutMs());

  await page.setContent(`
    <!DOCTYPE html>
    <html>
    <head>
      <style>body { margin: 0; padding: 0; }</style>
    </head>
    <body>${sanitizedSvg}</body>
    </html>
  `);

  const bbox = await page.evaluate(
    /** @param {string} id */
    (id) => {
      // eslint-disable-next-line no-undef
      const element = document.getElementById(id);
      if (!element) {
        return null;
      }

      // Type assertion: getBBox is only available on SVGGraphicsElement
      // Cast through unknown to satisfy TypeScript's strict type checking
      const svgElement = /** @type {SVGGraphicsElement} */ (/** @type {unknown} */ (element));
      const rect = svgElement.getBBox();
      return {
        x: rect.x + rect.width / 2,
        y: rect.y + rect.height / 2
      };
    },
    objectId
  );

  await page.close();
  return bbox;
}

// ═══════════════════════════════════════════════════════════════════════════
// FILE TYPE DETECTION AND PNG ANALYSIS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Detect file type based on extension
 * @param {string} filePath - Path to the file
 * @returns {FileType} File type ('svg' or 'png')
 */
function getFileType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.svg') return 'svg';
  if (ext === '.png') return 'png';
  throw new ValidationError(
    `Unsupported file type: ${ext}. Only .svg and .png files are supported.`
  );
}

/**
 * Get PNG image dimensions
 * @param {string} pngPath - Path to the PNG file
 * @returns {PNGInfo} PNG dimensions and aspect ratio
 */
function getPngInfo(pngPath) {
  // SECURITY: Validate PNG path
  const safePath = validateFilePath(pngPath, {
    allowedDirs: getAllowedDirs(),
    requiredExtensions: ['.png'],
    mustExist: true
  });

  const { PNG } = require('pngjs');
  const pngData = fs.readFileSync(safePath);
  const png = PNG.sync.read(pngData);

  return {
    width: png.width,
    height: png.height,
    aspectRatio: png.width / png.height
  };
}

/**
 * Compare two PNG files directly (no rendering needed)
 * @param {string} png1Path - Path to first PNG file
 * @param {string} png2Path - Path to second PNG file
 * @param {ComparisonArgs} args - Comparison arguments
 * @returns {Promise<ComparisonResult>} Comparison result
 */
async function comparePngToPng(png1Path, png2Path, args) {
  // SECURITY: Validate PNG paths with allowed directories
  const safePng1Path = validateFilePath(png1Path, {
    requiredExtensions: ['.png'],
    mustExist: true,
    allowedDirs: getAllowedDirs()
  });
  const safePng2Path = validateFilePath(png2Path, {
    requiredExtensions: ['.png'],
    mustExist: true,
    allowedDirs: getAllowedDirs()
  });

  // Get PNG dimensions and validate they match
  const pngInfo1 = getPngInfo(safePng1Path);
  const pngInfo2 = getPngInfo(safePng2Path);

  if (pngInfo1.width !== pngInfo2.width || pngInfo1.height !== pngInfo2.height) {
    throw new ValidationError(
      `PNG files have different dimensions: ${pngInfo1.width}x${pngInfo1.height} vs ${pngInfo2.width}x${pngInfo2.height}. ` +
        `For PNG-to-PNG comparison, images must have identical dimensions.`
    );
  }

  if (args.verbose && !args.json) {
    console.log(`PNG 1: ${safePng1Path} (${pngInfo1.width}x${pngInfo1.height})`);
    console.log(`PNG 2: ${safePng2Path} (${pngInfo2.width}x${pngInfo2.height})`);
  }

  // Set default output diff file if not provided
  let outDiff = args.outDiff;
  if (!outDiff) {
    const base1 = path.basename(png1Path, '.png');
    const base2 = path.basename(png2Path, '.png');
    outDiff = `${base1}_vs_${base2}_diff.png`;
  }

  // Compare images directly
  const result = await compareImages(safePng1Path, safePng2Path, outDiff, args.threshold);

  return {
    svg1: png1Path, // Using svg1/svg2 keys for backward compat with result type
    svg2: png2Path,
    totalPixels: result.totalPixels,
    differentPixels: result.differentPixels,
    diffPercentage: parseFloat(result.diffPercentage),
    threshold: args.threshold,
    diffImage: outDiff
  };
}

/**
 * Compare an SVG file to a PNG file by rendering SVG at PNG's resolution
 * @param {string} svgPath - Path to SVG file
 * @param {string} pngPath - Path to PNG file (reference)
 * @param {ComparisonArgs} args - Comparison arguments
 * @param {import('puppeteer').Browser} browser - Puppeteer browser instance
 * @param {boolean} svgFirst - True if SVG is the first file, false if second
 * @returns {Promise<ComparisonResult>} Comparison result
 */
async function compareSvgToPng(svgPath, pngPath, args, browser, svgFirst) {
  // SECURITY: Validate file paths with allowed directories
  const safeSvgPath = validateFilePath(svgPath, {
    requiredExtensions: ['.svg'],
    mustExist: true,
    allowedDirs: getAllowedDirs()
  });
  const safePngPath = validateFilePath(pngPath, {
    requiredExtensions: ['.png'],
    mustExist: true,
    allowedDirs: getAllowedDirs()
  });

  // Get PNG dimensions - this is the target resolution
  const pngInfo = getPngInfo(safePngPath);

  if (args.verbose && !args.json) {
    console.log(`SVG: ${safeSvgPath}`);
    console.log(`PNG: ${safePngPath} (${pngInfo.width}x${pngInfo.height})`);
    console.log(`Rendering SVG at ${pngInfo.width}x${pngInfo.height} to match PNG resolution`);
  }

  // Set default output diff file if not provided
  let outDiff = args.outDiff;
  if (!outDiff) {
    const baseSvg = path.basename(svgPath, '.svg');
    const basePng = path.basename(pngPath, '.png');
    outDiff = svgFirst ? `${baseSvg}_vs_${basePng}_diff.png` : `${basePng}_vs_${baseSvg}_diff.png`;
  }

  // Create temp directory for rendered SVG
  const tempDir = path.join(process.cwd(), '.tmp-compare');
  if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
  }

  const renderedSvgPath = path.join(
    tempDir,
    `svg_rendered_${Date.now()}_${Math.random().toString(36).slice(2, 11)}.png`
  );

  try {
    // Render SVG at exactly the PNG's resolution
    await renderSvgToPng(safeSvgPath, renderedSvgPath, pngInfo.width, pngInfo.height, browser);

    // Compare the rendered SVG with the reference PNG
    const result = await compareImages(renderedSvgPath, safePngPath, outDiff, args.threshold);

    // Clean up temp file
    fs.unlinkSync(renderedSvgPath);

    return {
      svg1: svgFirst ? svgPath : pngPath,
      svg2: svgFirst ? pngPath : svgPath,
      totalPixels: result.totalPixels,
      differentPixels: result.differentPixels,
      diffPercentage: parseFloat(result.diffPercentage),
      threshold: args.threshold,
      diffImage: outDiff
    };
  } catch (error) {
    // Clean up temp file on error
    try {
      if (fs.existsSync(renderedSvgPath)) {
        fs.unlinkSync(renderedSvgPath);
      }
      // eslint-disable-next-line no-unused-vars
    } catch (_err) {
      // Ignore cleanup errors
    }
    throw error;
  }
}

/**
 * Main comparison function that handles all file type combinations
 * Routes to appropriate comparison logic based on input file types:
 * - SVG vs SVG: Full SVG comparison with alignment, resolution modes, aspect ratio checking
 * - PNG vs PNG: Direct pixel comparison (dimensions must match)
 * - SVG vs PNG: Render SVG to match PNG resolution, then compare
 *
 * @param {string} file1Path - Path to first file (SVG or PNG)
 * @param {string} file2Path - Path to second file (SVG or PNG)
 * @param {ComparisonArgs} args - Comparison arguments
 * @param {import('puppeteer').Browser} browser - Puppeteer browser instance
 * @param {PinContext} [pin] - Caller-owned pinned-frame state. When given, the
 *   pinned temp files are left for the caller to delete (main() embeds them in
 *   its HTML report first); when omitted they are deleted before returning.
 * @returns {Promise<ComparisonResult>} Comparison result
 */
async function performFileComparison(file1Path, file2Path, args, browser, pin) {
  // Detect file types
  const type1 = getFileType(file1Path);
  const type2 = getFileType(file2Path);

  if (args.verbose && !args.json) {
    console.log(`File 1: ${file1Path} (${type1})`);
    console.log(`File 2: ${file2Path} (${type2})`);
  }

  // FBF.SVG preprocessing: if --fbf-frame / --fbf-frame-a / --fbf-frame-b
  // were passed, pin the corresponding side(s) to a temp .svg file written
  // alongside the source. The temp paths are substituted in place so every
  // downstream comparison routine works unchanged. Temp files are deleted
  // in a finally block, even on failure: here when the caller passed no
  // `pin`, otherwise by the caller once its HTML report is written
  // (TRDD-HYW6HHP5). Aspect ratio is unchanged
  // by pinning (the FBF's viewBox/width/height are inherited verbatim),
  // so the existing aspect-ratio enforcement (further down the pipeline)
  // continues to apply to the pinned side just as it would to any SVG.
  const ownsPin = !pin;
  /** @type {PinContext} */
  const pinState = pin || { tempFiles: [] };
  // WHY remember originals: comparison reports include the input file
  // paths in svg1/svg2/diffImage/HTML. Without restoration, the report
  // would show the user's `anim.fbf.svg` as
  // `anim.fbf.fbf-pin-sideA-FRAME00007-xyz.svg`, which is a confusing
  // implementation leak. We rewrite the temp paths back to the originals
  // (annotated with `(frame N)`) before returning the result. Those labels
  // are display text only, never paths: the HTML report takes the real files
  // from pinState (TRDD-HYW6HHP5), because a label such as
  // `anim.fbf.svg (frame 2/#FRAME00002)` fails the path check.
  const originalFile1 = file1Path;
  const originalFile2 = file2Path;
  /** @type {Map<string, string>} */
  const tempToDisplay = new Map();
  try {
    const pinned1 = await maybeApplyFbfPin({
      side: 'A',
      filePath: file1Path,
      fileType: type1,
      perSideFrame: args.fbfFrameA ?? null,
      globalFrame: args.fbfFrame ?? null,
      args
    });
    if (pinned1.tempPath) {
      file1Path = pinned1.path;
      pinState.tempFiles.push(pinned1.tempPath);
      pinState.side1 = {
        contentPath: pinned1.tempPath,
        sourcePath: originalFile1,
        frame: `frame ${pinned1.frameNumber}/#${pinned1.frameId}`,
        nameTag: `_frame${pinned1.frameNumber}`
      };
      tempToDisplay.set(
        pinned1.tempPath,
        `${originalFile1} (frame ${pinned1.frameNumber}/#${pinned1.frameId})`
      );
    }
    const pinned2 = await maybeApplyFbfPin({
      side: 'B',
      filePath: file2Path,
      fileType: type2,
      perSideFrame: args.fbfFrameB ?? null,
      globalFrame: args.fbfFrame ?? null,
      args
    });
    if (pinned2.tempPath) {
      file2Path = pinned2.path;
      pinState.tempFiles.push(pinned2.tempPath);
      pinState.side2 = {
        contentPath: pinned2.tempPath,
        sourcePath: originalFile2,
        frame: `frame ${pinned2.frameNumber}/#${pinned2.frameId}`,
        nameTag: `_frame${pinned2.frameNumber}`
      };
      tempToDisplay.set(
        pinned2.tempPath,
        `${originalFile2} (frame ${pinned2.frameNumber}/#${pinned2.frameId})`
      );
    }

    // If --fbf-frame (global) was passed but neither side was an FBF.SVG,
    // that's almost certainly a user mistake — fail loud so we don't
    // silently compare two non-FBF inputs and pretend the flag did
    // something.
    if (
      args.fbfFrame !== null &&
      args.fbfFrame !== undefined &&
      !pinned1.tempPath &&
      !pinned2.tempPath
    ) {
      throw new ValidationError(
        `--fbf-frame ${args.fbfFrame} was supplied but neither input is an FBF.SVG ` +
          `(use --fbf-frame-a / --fbf-frame-b for per-side overrides, or omit --fbf-frame).`
      );
    }

    // Route to appropriate comparison function (paths may now point at
    // pinned temp files written next to the originals).
    /** @type {ComparisonResult} */
    let result;
    if (type1 === 'svg' && type2 === 'svg') {
      // SVG vs SVG: Use full SVG comparison with all features
      result = await performSingleComparison(file1Path, file2Path, args, browser);
    } else if (type1 === 'png' && type2 === 'png') {
      // PNG vs PNG: Direct comparison (dimensions must match)
      result = await comparePngToPng(file1Path, file2Path, args);
    } else if (type1 === 'svg' && type2 === 'png') {
      // SVG vs PNG: Render SVG at PNG resolution
      result = await compareSvgToPng(file1Path, file2Path, args, browser, true);
    } else if (type1 === 'png' && type2 === 'svg') {
      // PNG vs SVG: Render SVG at PNG resolution (order flipped)
      result = await compareSvgToPng(file2Path, file1Path, args, browser, false);
    } else {
      throw new ValidationError(`Unsupported file type combination: ${type1} vs ${type2}`);
    }

    // Replace any temp pinned-file path in the result with the original
    // FBF path + frame annotation. svg1/svg2 are the documented user-
    // facing fields; defensive lookups use the temp→display map.
    if (result && tempToDisplay.size > 0) {
      if (result.svg1 && tempToDisplay.has(result.svg1)) {
        result.svg1 = tempToDisplay.get(result.svg1) || result.svg1;
      }
      if (result.svg2 && tempToDisplay.has(result.svg2)) {
        result.svg2 = tempToDisplay.get(result.svg2) || result.svg2;
      }
    }
    return result;
  } finally {
    // WHY only when not caller-owned (TRDD-HYW6HHP5): main() keeps the files until
    // its HTML report has embedded the pinned frame, then deletes them itself.
    if (ownsPin) {
      removePinnedTempFiles(pinState, args.verbose);
    }
  }
}

/**
 * Deletes the pinned FBF temp files of one comparison. Best effort: a failure is
 * logged in verbose mode but never propagates, since a 1-frame SVG left behind is
 * harmless and must not mask a real comparison error.
 *
 * @param {PinContext} pin - Pinned-frame state; its list is emptied
 * @param {boolean} [verbose] - Log files that could not be removed
 * @returns {void}
 */
function removePinnedTempFiles(pin, verbose) {
  // splice(0) empties the list, so a second call never deletes a file twice.
  for (const tmp of pin.tempFiles.splice(0)) {
    try {
      fs.unlinkSync(tmp);
    } catch (err) {
      if (verbose) {
        const errMsg = err instanceof Error ? err.message : String(err);
        console.error(`Could not remove FBF temp file ${tmp}: ${errMsg}`);
      }
    }
  }
}

/**
 * If the side-specific or global FBF frame is set AND the input is a real
 * FBF.SVG, write a pinned static SVG to a temp file next to the source
 * and return its path. Otherwise return the original path unchanged.
 *
 * Errors loudly when a per-side flag (--fbf-frame-a/--fbf-frame-b) is
 * passed but the corresponding input is not an FBF.SVG — that's a clear
 * user mistake worth catching early. The global --fbf-frame flag, by
 * contrast, applies opportunistically and never errors when one side
 * happens not to be FBF (the caller validates that at least ONE side
 * was pinned, after both have been processed).
 *
 * @param {object} opts
 * @param {'A'|'B'} opts.side
 * @param {string} opts.filePath
 * @param {FileType} opts.fileType
 * @param {number|null} opts.perSideFrame
 * @param {number|null} opts.globalFrame
 * @param {ComparisonArgs} opts.args
 * @returns {Promise<{ path: string, tempPath: string|null, frameId: string|null, frameNumber: number|null }>}
 */
async function maybeApplyFbfPin({ side, filePath, fileType, perSideFrame, globalFrame, args }) {
  const explicit = perSideFrame !== null && perSideFrame !== undefined;
  const requestedFrame = explicit ? perSideFrame : globalFrame;
  if (requestedFrame === null || requestedFrame === undefined) {
    return { path: filePath, tempPath: null, frameId: null, frameNumber: null };
  }

  if (fileType !== 'svg') {
    if (explicit) {
      throw new ValidationError(
        `--fbf-frame-${side.toLowerCase()} requires side ${side} to be an FBF.SVG, ` +
          `but ${path.basename(filePath)} is a ${fileType.toUpperCase()} file.`
      );
    }
    // Global flag: silently skip non-SVG sides.
    return { path: filePath, tempPath: null, frameId: null, frameNumber: null };
  }

  // Lazy require to keep the script's startup cost flat for users who
  // never touch FBF inputs.
  const { describeFbf, pinFrame: pinFbfFrame } = require('./lib/fbf.cjs');

  // Validate + read the source through the existing security-validated
  // path, so allowedDirs / shell-meta checks run before we touch disk.
  const safePath = validateFilePath(filePath, {
    allowedDirs: getAllowedDirs(),
    requiredExtensions: ['.svg'],
    mustExist: true
  });
  const content = readSVGFileSafe(safePath, { allowedDirs: getAllowedDirs() });
  const desc = describeFbf(content);

  if (!desc.isFbf) {
    if (explicit) {
      throw new ValidationError(
        `--fbf-frame-${side.toLowerCase()} requires side ${side} to be an FBF.SVG, ` +
          `but ${path.basename(filePath)} does not contain a <use id="PROSKENION"> ` +
          `with <g id="FRAMEnnnnn"> definitions.`
      );
    }
    return { path: filePath, tempPath: null, frameId: null, frameNumber: null };
  }

  // Pin the requested frame (this throws with a clear message if the
  // frame is out of range, and the message names the available range).
  const pinned = pinFbfFrame(content, requestedFrame);

  // Write the pinned content alongside the source so the temp file
  // lives in an already-allowed directory (no need to widen
  // allowedDirs). The basename embeds enough provenance to be obvious
  // if cleanup ever fails: <stem>.fbf-pin-side<A|B>-<frame>-<random>.svg
  const sourceDir = path.dirname(safePath);
  const stem = path.basename(safePath, '.svg');
  const rand = Math.random().toString(36).slice(2, 8);
  const tempPath = path.join(
    sourceDir,
    `${stem}.fbf-pin-side${side}-${pinned.frameId}-${rand}.svg`
  );
  // WHY: Validate the temp path through the same security gate that
  // input paths use, so we never write to a directory the user hasn't
  // implicitly authorized via --allow-paths or --trusted-mode (the
  // source dir is always allowed since we just read from it above).
  const safeTempPath = validateOutputPath(tempPath, {
    requiredExtensions: ['.svg'],
    allowedDirs: getAllowedDirs()
  });
  writeFileSafe(safeTempPath, pinned.svg, 'utf-8');

  if (args.verbose && !args.json && !args.quiet) {
    console.log(
      `FBF pin: side ${side} '${path.basename(filePath)}' -> frame ${pinned.frameNumber} ` +
        `(#${pinned.frameId} of ${pinned.totalFrames}) via ${path.basename(tempPath)}`
    );
  }

  return {
    path: safeTempPath,
    tempPath: safeTempPath,
    frameId: pinned.frameId,
    frameNumber: pinned.frameNumber
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// ALIGNMENT & RESOLUTION CALCULATION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Calculate render parameters for comparing two SVGs
 * @param {string} svg1Path - Path to first SVG file
 * @param {string} svg2Path - Path to second SVG file
 * @param {ComparisonArgs} args - Comparison arguments
 * @param {Browser} browser - Puppeteer browser instance
 * @returns {Promise<RenderParams>} Render parameters
 */
async function calculateRenderParams(svg1Path, svg2Path, args, browser) {
  const analysis1 = await analyzeSvg(svg1Path, browser);
  const analysis2 = await analyzeSvg(svg2Path, browser);

  if (!analysis1 || !analysis2) {
    throw new Error('Failed to analyze SVG files');
  }

  const params = {
    svg1: { offsetX: 0, offsetY: 0, width: 800, height: 600 },
    svg2: { offsetX: 0, offsetY: 0, width: 800, height: 600 },
    canvasWidth: 800,
    canvasHeight: 600
  };

  // Determine alignment offset
  let align1 = { x: 0, y: 0 };
  let align2 = { x: 0, y: 0 };

  switch (args.alignment) {
    case 'origin':
      // Both aligned at (0, 0) - default
      break;

    case 'viewbox-topleft':
      if (analysis1.viewBox) {
        align1 = { x: analysis1.viewBox.x, y: analysis1.viewBox.y };
      }
      if (analysis2.viewBox) {
        align2 = { x: analysis2.viewBox.x, y: analysis2.viewBox.y };
      }
      break;

    case 'viewbox-center':
      if (analysis1.viewBox) {
        align1 = { x: analysis1.viewBox.centerX, y: analysis1.viewBox.centerY };
      }
      if (analysis2.viewBox) {
        align2 = { x: analysis2.viewBox.centerX, y: analysis2.viewBox.centerY };
      }
      break;

    case 'object': {
      // alignmentParam is a string (object ID) in 'object' mode
      const objectId = /** @type {string} */ (args.alignmentParam);
      const bbox1 = await getObjectBBox(svg1Path, objectId, browser);
      const bbox2 = await getObjectBBox(svg2Path, objectId, browser);
      if (bbox1) {
        align1 = bbox1;
      }
      if (bbox2) {
        align2 = bbox2;
      }
      break;
    }

    case 'custom': {
      // alignmentParam is {x, y} object in 'custom' mode
      const customAlign = /** @type {{x: number, y: number}} */ (args.alignmentParam);
      align1 = customAlign;
      align2 = customAlign;
      break;
    }
  }

  // CRITICAL BUG FIX: Apply scale factor for detailed comparison
  // SVGs are extremely detailed - differences hidden at low resolution become visible at higher resolution
  // Example: A flower and a planet may look identical at 1024px but completely different at 4096px
  // Default scale is 4x to ensure fine details are captured and reduce sub-pixel variations
  const scale = args.scale || 4;

  // Determine resolution based on mode
  let width1, height1, width2, height2;

  switch (args.resolution) {
    case 'nominal':
      width1 = (analysis1.width || 800) * scale;
      height1 = (analysis1.height || 600) * scale;
      width2 = (analysis2.width || 800) * scale;
      height2 = (analysis2.height || 600) * scale;
      break;

    case 'viewbox':
      // BUG FIX: Use width/height attributes if available, NOT viewBox dimensions
      // When an SVG has both width/height attributes AND viewBox, the attributes
      // define the natural rendering size. Using viewBox dimensions for CSS sizing
      // causes incorrect rendering when the aspect ratios differ.
      // THEN apply scale factor for detailed comparison
      width1 = (analysis1.width || analysis1.viewBox?.width || 800) * scale;
      height1 = (analysis1.height || analysis1.viewBox?.height || 600) * scale;
      width2 = (analysis2.width || analysis2.viewBox?.width || 800) * scale;
      height2 = (analysis2.height || analysis2.viewBox?.height || 600) * scale;
      break;

    case 'full':
      // Would need to compute full drawing bbox - use viewbox as fallback for now
      // Apply scale factor for detailed comparison
      width1 = (analysis1.viewBox?.width || analysis1.width || 800) * scale;
      height1 = (analysis1.viewBox?.height || analysis1.height || 600) * scale;
      width2 = (analysis2.viewBox?.width || analysis2.width || 800) * scale;
      height2 = (analysis2.viewBox?.height || analysis2.height || 600) * scale;
      break;

    case 'scale': {
      // Scale both to match the larger one (uniform scaling)
      // Apply scale factor for detailed comparison
      const base1w = (analysis1.viewBox?.width || analysis1.width || 800) * scale;
      const base1h = (analysis1.viewBox?.height || analysis1.height || 600) * scale;
      const base2w = (analysis2.viewBox?.width || analysis2.width || 800) * scale;
      const base2h = (analysis2.viewBox?.height || analysis2.height || 600) * scale;

      const maxWidth = Math.max(base1w, base2w);
      const maxHeight = Math.max(base1h, base2h);
      width1 = width2 = maxWidth;
      height1 = height2 = maxHeight;
      break;
    }

    case 'stretch': {
      // Stretch both to match the larger one (non-uniform)
      // Apply scale factor for detailed comparison
      const base1w = (analysis1.viewBox?.width || analysis1.width || 800) * scale;
      const base1h = (analysis1.viewBox?.height || analysis1.height || 600) * scale;
      const base2w = (analysis2.viewBox?.width || analysis2.width || 800) * scale;
      const base2h = (analysis2.viewBox?.height || analysis2.height || 600) * scale;

      const stretchWidth = Math.max(base1w, base2w);
      const stretchHeight = Math.max(base1h, base2h);
      width1 = width2 = stretchWidth;
      height1 = height2 = stretchHeight;
      break;
    }

    case 'clip': {
      // Clip both to match the smaller one
      // Apply scale factor for detailed comparison
      const base1w = (analysis1.viewBox?.width || analysis1.width || 800) * scale;
      const base1h = (analysis1.viewBox?.height || analysis1.height || 600) * scale;
      const base2w = (analysis2.viewBox?.width || analysis2.width || 800) * scale;
      const base2h = (analysis2.viewBox?.height || analysis2.height || 600) * scale;

      const minWidth = Math.min(base1w, base2w);
      const minHeight = Math.min(base1h, base2h);
      width1 = width2 = minWidth;
      height1 = height2 = minHeight;
      break;
    }

    default:
      width1 = width2 = 800 * scale;
      height1 = height2 = 600 * scale;
  }

  // Calculate canvas size and offsets
  params.canvasWidth = Math.max(width1, width2);
  params.canvasHeight = Math.max(height1, height2);

  params.svg1.width = width1;
  params.svg1.height = height1;
  params.svg1.offsetX = align1.x - align2.x;
  params.svg1.offsetY = align1.y - align2.y;

  params.svg2.width = width2;
  params.svg2.height = height2;
  params.svg2.offsetX = 0;
  params.svg2.offsetY = 0;

  return params;
}

/**
 * Total wait in ms before each render of an SVG that does not animate: the
 * web-font wait runs first (capped at this), then a sleep fills the rest.
 * Default FONT_TIMEOUT_MS (8000); override with SVG_BBOX_FONT_TIMEOUT_MS.
 * A short value can make identical files report differences (TRDD-HYW6HHP5).
 * WHY fall back on bad input: a typo must neither turn the wait off nor make
 * it unbounded. An explicit "0" is accepted and skips the wait.
 * @returns {number}
 */
function getFontTimeoutMs() {
  const raw = process.env.SVG_BBOX_FONT_TIMEOUT_MS;
  if (raw === undefined || raw.trim() === '') return FONT_TIMEOUT_MS;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return FONT_TIMEOUT_MS;
  // WHY ceil, not floor: "0.5" must mean a short wait, not silently skip it
  // (only an explicit "0" skips). WHY clamp: setTimeout treats a delay above
  // 2^31-1 ms as 1 ms, which would turn the wait off instead of making it longer.
  return Math.min(Math.ceil(value), 2147483647);
}

/**
 * Elements and CSS that make an SVG change over time. Errs toward a match:
 * SMIL elements, CSS animations, and anything that loads a raster or video
 * (<image>, <feImage>, <img>, <video>: an animated GIF/APNG/SVG cannot be
 * detected from the text). An optional namespace prefix (<svg:animate>) is
 * allowed. Not covered: CSS url() images, because url() also names every
 * gradient and web font.
 */
const SVG_ANIMATION_PATTERN =
  /<(?:[\w.-]+:)?(?:animate|animateTransform|animateMotion|animateColor|set|image|feImage|img|video)\b|@keyframes|animation(?:-name)?\s*:/i;

/**
 * True when the SVG text may render differently depending on capture time.
 * @param {string} svgText - Sanitized SVG markup
 * @returns {boolean}
 */
function svgMayAnimate(svgText) {
  return SVG_ANIMATION_PATTERN.test(svgText);
}

/**
 * Wait until the page web fonts are loaded (document.fonts.ready), but at
 * most timeoutMs. Returns early when the page has no pending fonts.
 * @param {import('puppeteer').Page} page - Page whose fonts to wait for
 * @param {number} timeoutMs - Upper bound in ms; 0 skips the wait
 * @returns {Promise<void>}
 */
async function waitForFontsReady(page, timeoutMs) {
  if (timeoutMs <= 0) return;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const fontsReady = page
    .evaluate(async () => {
      /* eslint-disable no-undef */
      // WHY read offsetHeight first: it forces a layout, which starts the
      // loads of every font the text uses, so fonts.ready cannot resolve
      // before those loads are queued.
      void document.body.offsetHeight;
      if (document.fonts && document.fonts.ready) {
        await document.fonts.ready;
      }
      /* eslint-enable no-undef */
    })
    .then(
      () => /** @type {string | null} */ (null),
      // WHY return the error instead of throwing: the screenshot is still
      // taken, as with the old fixed sleep, but the failure is reported below.
      // A rejection that arrives after the cap won (for example after
      // page.close()) is also absorbed here, so it is never unhandled.
      (/** @type {unknown} */ err) => (err instanceof Error ? err.message : String(err))
    );
  /** @type {Promise<string>} */
  const cap = new Promise((resolve) => {
    timer = setTimeout(() => resolve('timeout'), timeoutMs);
  });
  try {
    const outcome = await Promise.race([fontsReady, cap]);
    // WHY warn on stderr: a render taken before fonts finished may differ
    // from the same SVG rendered with its fonts; stdout stays clean for --json.
    if (outcome === 'timeout') {
      console.warn(`sbb-compare: web fonts not ready after ${timeoutMs} ms; rendering anyway`);
    } else if (outcome !== null) {
      console.warn(`sbb-compare: font wait failed (${outcome}); rendering anyway`);
    }
  } finally {
    // WHY clearTimeout: a pending timer keeps Node alive for the whole cap
    // after the work is done (the same bug TRDD-35TMIRXG fixed for --backend cdp).
    clearTimeout(timer);
  }
}

/**
 * Wait before the capture of an SVG that does not animate: first for the web
 * fonts (capped at totalMs), then sleep the rest, so totalMs always passes.
 * @param {import('puppeteer').Page} page - Page about to be captured
 * @param {number} totalMs - Total wait in ms; 0 skips the wait
 * @returns {Promise<void>}
 */
async function waitForRenderSettle(page, totalMs) {
  if (totalMs <= 0) return;
  const start = Date.now();
  await waitForFontsReady(page, totalMs);
  // WHY pad instead of capturing as soon as fonts are ready (TRDD-HYW6HHP5):
  // with an early capture, two renders of the same SVG came out in one of two
  // anti-aliasing states (5,888 px apart on one asset, Brave 158 on macOS), so
  // identical files were reported different. The old fixed 8 s sleep gave
  // identical renders (10/10 sbb-compare runs, measured); in a separate render
  // harness, 2 s sleeps still flipped. The mechanism is not known; the long
  // wait is an observed workaround.
  const remaining = totalMs - (Date.now() - start);
  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// PNG RENDERING
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Render an SVG file to PNG
 * @param {string} svgPath - Path to the SVG file
 * @param {string} outputPath - Path for the output PNG
 * @param {number} width - Target width in pixels
 * @param {number} height - Target height in pixels
 * @param {Browser} browser - Puppeteer browser instance
 * @returns {Promise<void>}
 */
async function renderSvgToPng(svgPath, outputPath, width, height, browser) {
  // SECURITY: Read and sanitize SVG with allowed directories
  const safePath = validateFilePath(svgPath, {
    requiredExtensions: ['.svg'],
    mustExist: true,
    allowedDirs: getAllowedDirs()
  });
  const svgContent = readSVGFileSafe(safePath, { allowedDirs: getAllowedDirs() });
  const sanitizedSvg = sanitizeSVGContent(svgContent);

  // SECURITY: Validate output path (no allowedDirs - output can go anywhere user specifies)
  // WHY: Output paths are less risky than input paths (writing vs reading)
  // The user specifies where they want the output, we should respect that
  const safeOutputPath = validateOutputPath(outputPath, {
    requiredExtensions: ['.png']
  });

  const page = await browser.newPage();

  // SECURITY: Set page timeout (uses configurable timeout from --timeout flag)
  page.setDefaultTimeout(getTimeoutMs());

  await page.setViewport({ width: Math.ceil(width), height: Math.ceil(height) });

  // BUG FIX: The width/height parameters now correctly use the SVG's width/height
  // attributes (not viewBox dimensions). This ensures proper rendering when the
  // SVG has both attributes and viewBox with different aspect ratios.
  //
  // See calculateRenderParams() 'viewbox' mode for details on dimension selection.
  await page.setContent(`
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body {
          margin: 0;
          padding: 0;
          background: transparent;
        }
        svg {
          display: block;
          width: ${width}px;
          height: ${height}px;
        }
      </style>
    </head>
    <body>
      ${sanitizedSvg}
    </body>
    </html>
  `);

  // WHY a total wait, with fonts.ready first (TRDD-HOVRENBA, TRDD-HYW6HHP5):
  // TRDD-HOVRENBA replaced the fixed FONT_TIMEOUT_MS (8 s) sleep with a wait for
  // document.fonts.ready, to save time on SVGs with no web fonts. Then identical
  // files were reported different: an early capture lands in one of two
  // anti-aliasing states (measured; mechanism unknown). So the capture again
  // waits the whole configured time (SVG_BBOX_FONT_TIMEOUT_MS, default 8000;
  // 0 skips it); the fonts wait runs inside that time, not on top of it.
  // An SVG that may animate keeps the old fixed sleep: the sleep also fixed
  // WHEN it was captured, and an unpinned FBF.SVG was captured on a different
  // frame without it (measured). The env var does not shorten that sleep.
  if (svgMayAnimate(sanitizedSvg)) {
    await new Promise((resolve) => setTimeout(resolve, FONT_TIMEOUT_MS));
  } else {
    await waitForRenderSettle(page, getFontTimeoutMs());
  }

  // WHY a stable-capture loop (TRDD-HYW6HHP5): CI run 48974392241 (Linux, coverage job)
  // reported 36% difference for a file compared with itself, on all retries; it did not
  // reproduce on macOS (5 of 5 passes), so this guard is NOT proven to be the fix. A single
  // capture can land on a blank or half-painted frame under CPU starvation, so capture
  // until two consecutive captures are byte-identical (at most 5 captures); the last
  // capture is kept even if none matched. An SVG that may animate takes ONE capture:
  // its frame is pinned by the fixed sleep above and repeating captures would move it.
  const maxCaptures = svgMayAnimate(sanitizedSvg) ? 1 : 5;
  let previousCapture = null;
  let latestCapture = null;
  for (let attempt = 0; attempt < maxCaptures; attempt++) {
    latestCapture = await page.screenshot({ type: 'png', omitBackground: true });
    if (previousCapture && Buffer.compare(previousCapture, latestCapture) === 0) {
      break;
    }
    previousCapture = latestCapture;
    if (attempt < maxCaptures - 1) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  if (!latestCapture) {
    throw new Error('Screenshot capture produced no data');
  }
  // WHY: .tmp-compare is shared by concurrent sbb-compare processes (parallel tests, CI
  // coverage job); another process's empty-dir cleanup (rmdirSync) can remove it between
  // our mkdir and this write, giving ENOENT. Recreate it and retry once.
  try {
    fs.writeFileSync(safeOutputPath, latestCapture);
  } catch (writeErr) {
    if (
      !(writeErr instanceof Error) ||
      /** @type {NodeJS.ErrnoException} */ (writeErr).code !== 'ENOENT'
    ) {
      throw writeErr;
    }
    fs.mkdirSync(path.dirname(safeOutputPath), { recursive: true });
    fs.writeFileSync(safeOutputPath, latestCapture);
  }

  await page.close();
}

// ═══════════════════════════════════════════════════════════════════════════
// PIXEL COMPARISON
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Compare two PNG images pixel by pixel
 * @param {string} png1Path - Path to first PNG
 * @param {string} png2Path - Path to second PNG
 * @param {string} diffPath - Path for the diff output PNG
 * @param {number} threshold - Difference threshold (1-255)
 * @returns {Promise<ImageCompareResult>} Comparison result
 */
async function compareImages(png1Path, png2Path, diffPath, threshold) {
  // SECURITY: Validate PNG input paths with allowed directories
  const safePng1Path = validateFilePath(png1Path, {
    requiredExtensions: ['.png'],
    mustExist: true,
    allowedDirs: getAllowedDirs()
  });
  const safePng2Path = validateFilePath(png2Path, {
    requiredExtensions: ['.png'],
    mustExist: true,
    allowedDirs: getAllowedDirs()
  });

  // SECURITY: Validate diff output path (no allowedDirs - output can go anywhere)
  // WHY no allowedDirs: Output paths are less risky than input paths
  // The user specifies where they want the diff image, we respect that
  const safeDiffPath = validateOutputPath(diffPath, {
    requiredExtensions: ['.png']
  });

  // Read PNG files using a simple PNG library approach
  // For now, we'll use a Node.js implementation
  const { PNG } = require('pngjs');

  const png1Data = fs.readFileSync(safePng1Path);
  const png2Data = fs.readFileSync(safePng2Path);

  const png1 = PNG.sync.read(png1Data);
  const png2 = PNG.sync.read(png2Data);

  // Ensure images are same size
  const width = Math.max(png1.width, png2.width);
  const height = Math.max(png1.height, png2.height);

  // Create diff image
  const diff = new PNG({ width, height });

  let differentPixels = 0;
  const totalPixels = width * height;
  const thresholdValue = threshold; // threshold is already 1-255

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (width * y + x) << 2;

      // Get pixel values (handle images of different sizes)
      // Use ?? 0 to satisfy TypeScript's undefined check on array access
      const r1 = x < png1.width && y < png1.height ? (png1.data[idx] ?? 0) : 0;
      const g1 = x < png1.width && y < png1.height ? (png1.data[idx + 1] ?? 0) : 0;
      const b1 = x < png1.width && y < png1.height ? (png1.data[idx + 2] ?? 0) : 0;
      const a1 = x < png1.width && y < png1.height ? (png1.data[idx + 3] ?? 0) : 0;

      const r2 = x < png2.width && y < png2.height ? (png2.data[idx] ?? 0) : 0;
      const g2 = x < png2.width && y < png2.height ? (png2.data[idx + 1] ?? 0) : 0;
      const b2 = x < png2.width && y < png2.height ? (png2.data[idx + 2] ?? 0) : 0;
      const a2 = x < png2.width && y < png2.height ? (png2.data[idx + 3] ?? 0) : 0;

      // Check if pixels are different (any RGBA channel differs by more than threshold)
      const rDiff = Math.abs(r1 - r2);
      const gDiff = Math.abs(g1 - g2);
      const bDiff = Math.abs(b1 - b2);
      const aDiff = Math.abs(a1 - a2);

      const isDifferent =
        rDiff > thresholdValue ||
        gDiff > thresholdValue ||
        bDiff > thresholdValue ||
        aDiff > thresholdValue;

      if (isDifferent) {
        differentPixels++;
        // White pixel for different
        diff.data[idx] = 255;
        diff.data[idx + 1] = 255;
        diff.data[idx + 2] = 255;
        diff.data[idx + 3] = 255;
      } else {
        // Black pixel for same
        diff.data[idx] = 0;
        diff.data[idx + 1] = 0;
        diff.data[idx + 2] = 0;
        diff.data[idx + 3] = 255;
      }
    }
  }

  // SECURITY: Write diff image with safe write
  const buffer = PNG.sync.write(diff);
  writeFileSafe(safeDiffPath, buffer);

  // Calculate diff percentage: (different pixels / total pixels) * 100
  // This is an exact, unambiguous calculation
  const diffPercentage = (differentPixels / totalPixels) * 100;

  return {
    totalPixels,
    differentPixels,
    diffPercentage: diffPercentage.toFixed(2)
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// HTML REPORT GENERATION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Escape text for HTML element content and double- or single-quoted attributes.
 * WHY: the report inserts file names and CLI values into attributes and text. The
 * path validator rejects < > & in file names but accepts quotes, so a name such as
 * x" data-x="1.svg closed the attribute it was placed in.
 * @param {unknown} value - Value to escape (converted with String())
 * @returns {string} Escaped text
 */
function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Build an href for a local file path, ready to put in a quoted attribute.
 * WHY per-segment encodeURIComponent: # ? % in a file name would otherwise start a
 * fragment, a query or an escape sequence and the link would open the wrong file.
 * encodeURI would leave # and ? alone. The separators stay, so the path keeps working.
 * @param {string} filePath - Path relative to the report (or absolute)
 * @returns {string} Percent-encoded, HTML-escaped href
 */
function toFileHref(filePath) {
  if (path.isAbsolute(filePath)) {
    // WHY: on Windows path.relative returns an absolute path for another drive,
    // and an encoded drive letter (C%3A) would not resolve.
    return escapeHtml(pathToFileURL(filePath).href);
  }
  const segments = filePath.split(path.sep === '\\' ? /[\\/]/ : '/');
  return escapeHtml(segments.map((segment) => encodeURIComponent(segment)).join('/'));
}

/**
 * Generate an HTML report for SVG comparison
 * @param {string} svg1Path - Path to first SVG file (the pinned temp file when side 1 was pinned)
 * @param {string} svg2Path - Path to second SVG file (the pinned temp file when side 2 was pinned)
 * @param {string} diffPngPath - Path to the diff PNG image
 * @param {ImageCompareResult} result - Comparison result
 * @param {ComparisonArgs} args - Comparison arguments
 * @param {SVGAnalysis} svgAnalysis1 - Analysis of first SVG
 * @param {SVGAnalysis} svgAnalysis2 - Analysis of second SVG
 * @param {{ svg1?: PinnedSide, svg2?: PinnedSide }} [pinnedSides] - Sides pinned to an FBF frame
 * @returns {Promise<string>} Path to the generated HTML report
 */
async function generateHtmlReport(
  svg1Path,
  svg2Path,
  diffPngPath,
  result,
  args,
  svgAnalysis1,
  svgAnalysis2,
  pinnedSides = {}
) {
  // SECURITY: Validate and read SVG files with allowed directories
  const safeSvg1Path = validateFilePath(svg1Path, {
    requiredExtensions: ['.svg'],
    mustExist: true,
    allowedDirs: getAllowedDirs()
  });
  const safeSvg2Path = validateFilePath(svg2Path, {
    requiredExtensions: ['.svg'],
    mustExist: true,
    allowedDirs: getAllowedDirs()
  });
  const svg1Content = readSVGFileSafe(safeSvg1Path, { allowedDirs: getAllowedDirs() });
  const svg2Content = readSVGFileSafe(safeSvg2Path, { allowedDirs: getAllowedDirs() });

  // SECURITY: Sanitize SVG content (for embedding in HTML)
  const sanitizedSvg1 = sanitizeSVGContent(svg1Content);
  const sanitizedSvg2 = sanitizeSVGContent(svg2Content);

  // SECURITY: Validate diff PNG path with allowed directories
  const safeDiffPngPath = validateFilePath(diffPngPath, {
    requiredExtensions: ['.png'],
    mustExist: true,
    allowedDirs: getAllowedDirs()
  });
  const diffPngBuffer = fs.readFileSync(safeDiffPngPath);
  const diffPngBase64 = diffPngBuffer.toString('base64');

  // WHY the source (TRDD-HYW6HHP5): a pinned side is read from a temp file that is
  // deleted after the report, so the link, the date and the report name use the
  // original input, and the shown name says which frame was pinned.
  const svg1Source = pinnedSides.svg1 ? pinnedSides.svg1.sourcePath : svg1Path;
  const svg2Source = pinnedSides.svg2 ? pinnedSides.svg2.sourcePath : svg2Path;
  const svg1NameTag = pinnedSides.svg1 ? pinnedSides.svg1.nameTag : '';
  const svg2NameTag = pinnedSides.svg2 ? pinnedSides.svg2.nameTag : '';

  // Get relative paths for links
  const svg1Relative = path.relative(process.cwd(), svg1Source);
  const svg2Relative = path.relative(process.cwd(), svg2Source);
  const svg1Text = pinnedSides.svg1 ? `${svg1Relative} (${pinnedSides.svg1.frame})` : svg1Relative;
  const svg2Text = pinnedSides.svg2 ? `${svg2Relative} (${pinnedSides.svg2.frame})` : svg2Relative;

  // Get file modification dates
  const svg1Stats = fs.statSync(svg1Source);
  const svg2Stats = fs.statSync(svg2Source);
  /** @param {Date} date - Date to format */
  const formatDate = (date) =>
    date.toLocaleString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  const svg1Modified = formatDate(svg1Stats.mtime);
  const svg2Modified = formatDate(svg2Stats.mtime);

  // Format viewBox info
  /** @param {ViewBoxInfo|null} vb - ViewBox info to format */
  const formatViewBox = (vb) => {
    if (!vb) {
      return 'none';
    }
    return `${vb.x} ${vb.y} ${vb.width} ${vb.height}`;
  };

  // Format resolution info
  /** @param {SVGAnalysis} analysis - SVG analysis to format */
  const formatResolution = (analysis) => {
    const w = analysis.width || (analysis.viewBox ? analysis.viewBox.width : 'none');
    const h = analysis.height || (analysis.viewBox ? analysis.viewBox.height : 'none');
    return `${w} × ${h}`;
  };

  const html = `<!DOCTYPE html>
<html lang="en" data-theme="light">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>SVG Comparison Report - SVG-BBOX</title>
  <style>
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }

    /* Light theme (default) */
    :root, [data-theme="light"] {
      --bg-primary: #f5f5f5;
      --bg-secondary: white;
      --bg-tertiary: #fafafa;
      --bg-settings: #ecf0f1;
      --bg-result: #e8f5e9;
      --text-primary: #333;
      --text-secondary: #555;
      --text-tertiary: #2c3e50;
      --border-primary: #ddd;
      --border-secondary: #e0e0e0;
      --border-tertiary: #f0f0f0;
      --accent-primary: #3498db;
      --accent-secondary: #4caf50;
      --accent-result: #2e7d32;
      --shadow: rgba(0,0,0,0.1);
      /* Tooltip colors - soft pastel blue */
      --tooltip-bg: #e3f2fd;
      --tooltip-text: #1565c0;
      --tooltip-border: #90caf9;
      --tooltip-shadow: rgba(33, 150, 243, 0.15);
    }

    /* Dark theme */
    [data-theme="dark"] {
      --bg-primary: #1a1a1a;
      --bg-secondary: #2d2d2d;
      --bg-tertiary: #252525;
      --bg-settings: #3a3a3a;
      --bg-result: #1e3a1e;
      --text-primary: #e0e0e0;
      --text-secondary: #b0b0b0;
      --text-tertiary: #f0f0f0;
      --border-primary: #404040;
      --border-secondary: #505050;
      --border-tertiary: #353535;
      --accent-primary: #5dade2;
      --accent-secondary: #66bb6a;
      --accent-result: #81c784;
      --shadow: rgba(0,0,0,0.5);
      /* Tooltip colors - soft pastel purple/blue */
      --tooltip-bg: #4a4a6a;
      --tooltip-text: #e8eaf6;
      --tooltip-border: #7986cb;
      --tooltip-shadow: rgba(63, 81, 181, 0.3);
    }

    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
      background: var(--bg-primary);
      padding: 20px;
      color: var(--text-primary);
      transition: background-color 0.3s, color 0.3s;
    }

    .container {
      max-width: 1800px;
      margin: 0 auto;
      background: var(--bg-secondary);
      border-radius: 8px;
      box-shadow: 0 2px 8px var(--shadow);
      padding: 30px;
    }

    h1 {
      color: var(--text-tertiary);
      margin-bottom: 20px;
      font-size: 28px;
      text-align: center;
    }

    .settings-summary {
      background: var(--bg-settings);
      padding: 20px;
      border-radius: 6px;
      margin-bottom: 30px;
      border-left: 4px solid var(--accent-primary);
    }

    .settings-summary h2 {
      font-size: 18px;
      margin-bottom: 12px;
      color: var(--text-tertiary);
    }

    .settings-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 12px;
    }

    .setting-item {
      display: flex;
      align-items: baseline;
    }

    .setting-label {
      font-weight: 600;
      margin-right: 8px;
      color: var(--text-secondary);
    }

    .setting-value {
      color: var(--text-tertiary);
      font-family: 'Courier New', monospace;
    }

    .comparison-grid {
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 20px;
      margin-top: 20px;
    }

    .svg-panel {
      border: 1px solid var(--border-primary);
      border-radius: 6px;
      padding: 15px;
      background: var(--bg-tertiary);
    }

    .panel-header {
      margin-bottom: 12px;
    }

    .panel-title {
      font-size: 16px;
      font-weight: 600;
      color: var(--text-tertiary);
      margin-bottom: 8px;
    }

    .file-link {
      display: inline-block;
      color: var(--accent-primary);
      text-decoration: none;
      font-size: 13px;
      word-break: break-all;
      padding: 4px 8px;
      background: var(--bg-secondary);
      border-radius: 4px;
      border: 1px solid var(--border-primary);
      transition: all 0.2s;
    }

    .file-link:hover {
      background: var(--accent-primary);
      color: white;
    }

    .svg-container {
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: 4px;
      padding: 15px;
      margin: 12px 0;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 300px;
    }

    .svg-container svg {
      display: block;

      /* ═══════════════════════════════════════════════════════════════════════
       * CRITICAL: SVG Border Sizing - DO NOT MODIFY
       * ═══════════════════════════════════════════════════════════════════════
       *
       * GOAL: Border must wrap tightly around SVG at its rendered size,
       *       NOT expand with browser window or container.
       *
       * SOLUTION:
       *   - width: auto    (SVG uses intrinsic width, NOT container width)
       *   - height: auto   (SVG uses intrinsic height, maintains aspect ratio)
       *   - max-width: 600px   (constrains large SVGs to fit viewport)
       *   - max-height: 500px  (constrains large SVGs to fit viewport)
       *
       * WHY THIS WORKS:
       *   - "width: auto" means SVG does NOT stretch to fill container
       *   - SVG renders at natural size, limited by max-width/max-height
       *   - Border wraps actual rendered SVG, not container boundaries
       *   - When window expands, border stays with SVG (doesn't expand)
       *
       * WHAT DOESN'T WORK:
       *   ❌ max-width: 100%     (makes SVG expand with container)
       *   ❌ width: 100%         (forces SVG to fill container width)
       *   ❌ wrapper span        (adds complexity, still expands)
       *   ❌ no max constraints  (SVGs too large for viewport)
       *
       * TESTED AND VERIFIED - DO NOT CHANGE UNLESS TESTING NEW APPROACH
       * ═══════════════════════════════════════════════════════════════════════
       */
      max-width: 600px;
      max-height: 500px;
      width: auto;
      height: auto;

      /* Dotted border matching sbb-extract - shows actual SVG boundary */
      border: 1px dashed rgba(0,0,0,0.4);
      padding: 4px;
    }

    [data-theme="dark"] .svg-container svg {
      border-color: rgba(255,255,255,0.3);
    }

    .diff-container {
      background: var(--bg-secondary);
      border: 1px solid var(--border-primary);
      border-radius: 4px;
      padding: 15px;
      margin: 12px 0;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 300px;
    }

    .diff-container img {
      max-width: 100%;
      max-height: 500px;
      height: auto;
      image-rendering: pixelated;
    }

    .info-panel {
      background: var(--bg-secondary);
      border: 1px solid var(--border-secondary);
      border-radius: 4px;
      padding: 12px;
      font-size: 13px;
      margin-top: 12px;
    }

    .info-row {
      display: flex;
      justify-content: space-between;
      padding: 6px 0;
      border-bottom: 1px solid var(--border-tertiary);
    }

    .info-row:last-child {
      border-bottom: none;
    }

    .info-label {
      font-weight: 600;
      color: var(--text-secondary);
    }

    .info-value {
      color: var(--text-tertiary);
      font-family: 'Courier New', monospace;
      text-align: right;
    }

    .result-panel {
      background: var(--bg-result);
      border: 2px solid var(--accent-secondary);
      border-radius: 6px;
      padding: 20px;
      text-align: center;
      margin-top: 12px;
    }

    .result-percentage {
      font-size: 48px;
      font-weight: 700;
      color: var(--accent-result);
      margin: 10px 0;
    }

    .result-label {
      font-size: 14px;
      color: var(--text-secondary);
      text-transform: uppercase;
      letter-spacing: 1px;
    }

    .result-stats {
      margin-top: 15px;
      font-size: 13px;
      color: var(--text-secondary);
    }

    /* Header with logo */
    .header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      margin-bottom: 30px;
      padding-bottom: 20px;
      border-bottom: 2px solid var(--border-primary);
    }

    .logo {
      display: flex;
      align-items: center;
      gap: 12px;
    }

    .logo-emoji {
      font-size: 36px;
      line-height: 1;
    }

    .logo-text {
      font-size: 24px;
      font-weight: 700;
      color: var(--text-tertiary);
      letter-spacing: -0.5px;
    }

    /* Theme switcher */
    .theme-switcher {
      display: flex;
      align-items: center;
      gap: 10px;
      background: var(--bg-tertiary);
      padding: 8px 12px;
      border-radius: 20px;
      border: 1px solid var(--border-primary);
    }

    .theme-label {
      font-size: 13px;
      color: var(--text-secondary);
      font-weight: 500;
    }

    .theme-toggle {
      background: var(--accent-primary);
      border: none;
      border-radius: 16px;
      padding: 6px 12px;
      color: white;
      font-size: 12px;
      cursor: pointer;
      transition: all 0.2s;
      font-weight: 500;
    }

    .theme-toggle:hover {
      transform: scale(1.05);
      opacity: 0.9;
    }

    .theme-toggle:active {
      transform: scale(0.95);
    }

    /* File modification date */
    .file-modified {
      font-size: 11px;
      color: var(--text-secondary);
      margin-top: 4px;
      font-style: italic;
    }

    /* Tooltips */
    [data-tooltip] {
      position: relative;
      cursor: help;
    }

    /* Hide parent tooltip when hovering child with tooltip */
    [data-tooltip]:has([data-tooltip]:hover)::before,
    [data-tooltip]:has([data-tooltip]:hover)::after {
      opacity: 0 !important;
    }

    [data-tooltip]::before {
      content: attr(data-tooltip);
      position: absolute;
      bottom: 100%;
      left: 50%;
      transform: translateX(-50%) translateY(-8px);
      padding: 10px 14px;
      background: var(--tooltip-bg);
      color: var(--tooltip-text);
      border: 1px solid var(--tooltip-border);
      border-radius: 8px;
      font-size: 14px;
      white-space: nowrap;
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.3s, transform 0.3s;
      z-index: 1000;
      box-shadow: 0 4px 12px var(--tooltip-shadow);
      max-width: 320px;
      white-space: normal;
      text-align: center;
      line-height: 1.5;
      font-weight: 500;
    }

    [data-tooltip]::after {
      content: '';
      position: absolute;
      bottom: 100%;
      left: 50%;
      transform: translateX(-50%) translateY(-2px);
      border: 7px solid transparent;
      border-top-color: var(--tooltip-bg);
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.3s, transform 0.3s;
      z-index: 1000;
      filter: drop-shadow(0 1px 1px var(--tooltip-shadow));
    }

    [data-tooltip]:hover::before,
    [data-tooltip]:hover::after {
      opacity: 1;
      transform: translateX(-50%) translateY(-4px);
    }

    /* Tooltip positioning variants */
    [data-tooltip-pos="right"]::before {
      left: 100%;
      top: 50%;
      bottom: auto;
      transform: translateY(-50%) translateX(8px);
    }

    [data-tooltip-pos="right"]::after {
      left: 100%;
      top: 50%;
      bottom: auto;
      transform: translateY(-50%) translateX(2px);
      border: 7px solid transparent;
      border-right-color: var(--tooltip-bg);
      border-top-color: transparent;
    }

    [data-tooltip-pos="right"]:hover::before {
      transform: translateY(-50%) translateX(12px);
    }

    [data-tooltip-pos="right"]:hover::after {
      transform: translateY(-50%) translateX(6px);
    }

    @media (max-width: 1200px) {
      .comparison-grid {
        grid-template-columns: 1fr;
      }
    }
  </style>
  <script>
    // Theme detection and switching
    (function() {
      /**
       * Detect system theme preference
       * @returns {string} 'dark' or 'light'
       */
      function getSystemTheme() {
        if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
          return 'dark';
        }
        return 'light';
      }

      /**
       * Get stored theme or use system preference
       * @returns {string} 'dark' or 'light'
       */
      function getInitialTheme() {
        const stored = localStorage.getItem('svg-bbox-theme');
        return stored || getSystemTheme();
      }

      /**
       * Apply theme to document
       * @param {string} theme - 'dark' or 'light'
       * @returns {void}
       */
      function applyTheme(theme) {
        document.documentElement.setAttribute('data-theme', theme);
        localStorage.setItem('svg-bbox-theme', theme);
        updateThemeButton(theme);
      }

      /**
       * Update theme toggle button text
       * @param {string} theme - 'dark' or 'light'
       * @returns {void}
       */
      function updateThemeButton(theme) {
        const button = document.getElementById('theme-toggle');
        if (button) {
          button.textContent = theme === 'dark' ? '☀️ Light' : '🌙 Dark';
        }
      }

      // Toggle theme
      window.toggleTheme = function() {
        const current = document.documentElement.getAttribute('data-theme') || 'light';
        const next = current === 'dark' ? 'light' : 'dark';
        applyTheme(next);
      };

      // Listen for system theme changes
      if (window.matchMedia) {
        window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', e => {
          if (!localStorage.getItem('svg-bbox-theme')) {
            applyTheme(e.matches ? 'dark' : 'light');
          }
        });
      }

      // Apply initial theme
      applyTheme(getInitialTheme());
    })();
  </script>
</head>
<body>
  <div class="container">
    <!-- Header with logo and theme switcher -->
    <div class="header">
      <div class="logo" data-tooltip="Part of the SVG-BBOX toolkit - reliable SVG bounding box computation and manipulation tools">
        <span class="logo-emoji">📦</span>
        <span class="logo-text">SVG-BBOX</span>
      </div>
      <div class="theme-switcher">
        <span class="theme-label" data-tooltip="Choose between light and dark color themes. Auto-detects your system preference.">Theme:</span>
        <button id="theme-toggle" class="theme-toggle" onclick="toggleTheme()" data-tooltip="Toggle between light and dark theme. Your preference is saved locally.">🌙 Dark</button>
      </div>
    </div>

    <h1 data-tooltip="Visual comparison report generated by sbb-compare tool">📊 SVG Comparison Report</h1>

    <div class="settings-summary" data-tooltip="Configuration parameters used for this comparison">
      <h2>⚙️ Comparison Settings</h2>
      <div class="settings-grid">
        <div class="setting-item">
          <span class="setting-label" data-tooltip="How the two SVGs are positioned relative to each other before comparison">Alignment:</span>
          <span class="setting-value" data-tooltip="Alignment mode: ${escapeHtml(args.alignment)}${args.alignmentParam ? '. Parameters: ' + escapeHtml(JSON.stringify(args.alignmentParam)) : ''}">${escapeHtml(args.alignment)}${args.alignmentParam ? ` (${escapeHtml(JSON.stringify(args.alignmentParam))})` : ''}</span>
        </div>
        <div class="setting-item">
          <span class="setting-label" data-tooltip="How the render resolution is determined for comparison">Resolution:</span>
          <span class="setting-value" data-tooltip="Resolution mode determines the pixel dimensions used for rendering both SVGs">${escapeHtml(args.resolution)}</span>
        </div>
        <div class="setting-item">
          <span class="setting-label" data-tooltip="Sensitivity for pixel difference detection">Threshold:</span>
          <span class="setting-value" data-tooltip="Pixels differ if any RGBA channel differs by more than ${escapeHtml(args.threshold)}/256. Lower = more sensitive.">${escapeHtml(args.threshold)}/256</span>
        </div>
        <div class="setting-item">
          <span class="setting-label" data-tooltip="Aspect ratio preservation rule when scaling (uniform)">Meet Rule:</span>
          <span class="setting-value" data-tooltip="SVG preserveAspectRatio 'meet' rule for uniform scaling">${escapeHtml(args.meetRule)}</span>
        </div>
        <div class="setting-item">
          <span class="setting-label" data-tooltip="Aspect ratio rule when clipping (non-uniform)">Slice Rule:</span>
          <span class="setting-value" data-tooltip="SVG preserveAspectRatio 'slice' rule for clipping overflow">${escapeHtml(args.sliceRule)}</span>
        </div>
      </div>
    </div>

    <div class="comparison-grid">
      <!-- SVG 1 Panel -->
      <div class="svg-panel" data-tooltip="First SVG file in comparison">
        <div class="panel-header">
          <div class="panel-title" data-tooltip="The first SVG file being compared">📄 SVG 1</div>
          <a href="${toFileHref(svg1Relative)}" class="file-link" target="_blank" rel="noopener noreferrer" data-tooltip="Click to open original SVG file: ${escapeHtml(svg1Relative)}">${escapeHtml(svg1Text)}</a>
          <div class="file-modified" data-tooltip="File last modified timestamp from filesystem">${escapeHtml(svg1Modified)}</div>
        </div>
        <div class="svg-container" data-tooltip="Embedded SVG preview. Dotted border shows SVG boundaries.">
          ${sanitizedSvg1}
        </div>
        <div class="info-panel" data-tooltip="SVG attributes extracted from the file">
          <div class="info-row">
            <span class="info-label" data-tooltip="The viewBox attribute defines the coordinate system and aspect ratio">ViewBox:</span>
            <span class="info-value" data-tooltip="Format: x y width height. From SVG viewBox attribute.">${escapeHtml(formatViewBox(svgAnalysis1.viewBox))}</span>
          </div>
          <div class="info-row">
            <span class="info-label" data-tooltip="The width attribute in the SVG root element">Width:</span>
            <span class="info-value" data-tooltip="From SVG width attribute. 'none' means not specified.">${escapeHtml(svgAnalysis1.width || 'none')}</span>
          </div>
          <div class="info-row">
            <span class="info-label" data-tooltip="The height attribute in the SVG root element">Height:</span>
            <span class="info-value" data-tooltip="From SVG height attribute. 'none' means not specified.">${escapeHtml(svgAnalysis1.height || 'none')}</span>
          </div>
          <div class="info-row">
            <span class="info-label" data-tooltip="Calculated resolution used for rendering">Resolution:</span>
            <span class="info-value" data-tooltip="Computed from width/height attributes or viewBox dimensions">${escapeHtml(formatResolution(svgAnalysis1))}</span>
          </div>
        </div>
      </div>

      <!-- SVG 2 Panel -->
      <div class="svg-panel" data-tooltip="Second SVG file in comparison">
        <div class="panel-header">
          <div class="panel-title" data-tooltip="The second SVG file being compared">📄 SVG 2</div>
          <a href="${toFileHref(svg2Relative)}" class="file-link" target="_blank" rel="noopener noreferrer" data-tooltip="Click to open original SVG file: ${escapeHtml(svg2Relative)}">${escapeHtml(svg2Text)}</a>
          <div class="file-modified" data-tooltip="File last modified timestamp from filesystem">${escapeHtml(svg2Modified)}</div>
        </div>
        <div class="svg-container" data-tooltip="Embedded SVG preview. Dotted border shows SVG boundaries.">
          ${sanitizedSvg2}
        </div>
        <div class="info-panel" data-tooltip="SVG attributes extracted from the file">
          <div class="info-row">
            <span class="info-label" data-tooltip="The viewBox attribute defines the coordinate system and aspect ratio">ViewBox:</span>
            <span class="info-value" data-tooltip="Format: x y width height. From SVG viewBox attribute.">${escapeHtml(formatViewBox(svgAnalysis2.viewBox))}</span>
          </div>
          <div class="info-row">
            <span class="info-label" data-tooltip="The width attribute in the SVG root element">Width:</span>
            <span class="info-value" data-tooltip="From SVG width attribute. 'none' means not specified.">${escapeHtml(svgAnalysis2.width || 'none')}</span>
          </div>
          <div class="info-row">
            <span class="info-label" data-tooltip="The height attribute in the SVG root element">Height:</span>
            <span class="info-value" data-tooltip="From SVG height attribute. 'none' means not specified.">${escapeHtml(svgAnalysis2.height || 'none')}</span>
          </div>
          <div class="info-row">
            <span class="info-label" data-tooltip="Calculated resolution used for rendering">Resolution:</span>
            <span class="info-value" data-tooltip="Computed from width/height attributes or viewBox dimensions">${escapeHtml(formatResolution(svgAnalysis2))}</span>
          </div>
        </div>
      </div>

      <!-- Diff Panel -->
      <div class="svg-panel" data-tooltip="Visual difference map showing which pixels differ between the two SVGs">
        <div class="panel-header">
          <div class="panel-title" data-tooltip="Pixel-by-pixel comparison result">🔍 Visual Difference</div>
          <span class="file-link" style="cursor: default; pointer-events: none;" data-tooltip="Color coding: white pixels = different, black pixels = identical">White = Different, Black = Same</span>
        </div>
        <div class="diff-container" data-tooltip="Difference visualization PNG. Each pixel is white if any RGBA channel differs by more than threshold.">
          <img src="data:image/png;base64,${diffPngBase64}" alt="Difference visualization" data-tooltip="Generated by comparing rendered PNGs pixel-by-pixel. White = different, Black = same.">
        </div>
        <div class="result-panel" data-tooltip="Summary statistics of the comparison">
          <div class="result-label" data-tooltip="Percentage of pixels that differ between the two SVGs">Difference</div>
          <div class="result-percentage" data-tooltip="Calculated as: (different pixels / total pixels) × 100%">${escapeHtml(result.diffPercentage)}%</div>
          <div class="result-stats" data-tooltip="Pixel count: ${escapeHtml(result.differentPixels.toLocaleString())} different out of ${escapeHtml(result.totalPixels.toLocaleString())} total pixels">
            ${escapeHtml(result.differentPixels.toLocaleString())} of ${escapeHtml(result.totalPixels.toLocaleString())} pixels differ
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

  // Generate HTML filename
  // WHY the source name (TRDD-HYW6HHP5): a pinned side is read from a temp file with
  // a random name; the report is named after the input and the pinned frame instead.
  const svg1Base = path.basename(svg1Source, path.extname(svg1Source)) + svg1NameTag;
  const svg2Base = path.basename(svg2Source, path.extname(svg2Source)) + svg2NameTag;
  const htmlPath = `${svg1Base}_vs_${svg2Base}_comparison.html`;

  // SECURITY: Validate and write HTML output
  const safeHtmlPath = validateOutputPath(htmlPath, {
    requiredExtensions: ['.html']
  });
  writeFileSafe(safeHtmlPath, html, 'utf-8');

  return safeHtmlPath;
}

// ═══════════════════════════════════════════════════════════════════════════
// VIEWBOX REGENERATION & ASPECT RATIO VALIDATION
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Regenerate viewBox for an SVG file using sbb-fix-viewbox with --force
 * Returns path to the fixed SVG file
 *
 * DEPENDENCY NOTE:
 * This function depends on sbb-fix-viewbox.cjs as a subprocess.
 * It relies on the output being a valid SVG file with properly set
 * viewBox, width, and height attributes.
 *
 * The output format of sbb-fix-viewbox is a design contract - see the
 * "OUTPUT FORMAT CONTRACT" comment in sbb-fix-viewbox.cjs header.
 *
 * @param {string} svgPath - Path to the SVG file needing viewBox regeneration
 * @returns {Promise<string>} Path to the fixed SVG file with viewBox set
 * @throws {SVGBBoxError} If sbb-fix-viewbox fails to regenerate the viewBox
 */
async function regenerateViewBox(svgPath) {
  // Create output path with _viewbox_fixed suffix
  const outputPath = svgPath.replace(/\.svg$/i, '_viewbox_fixed.svg');

  // Run sbb-fix-viewbox with --force flag
  const fixViewboxScript = path.join(__dirname, 'sbb-fix-viewbox.cjs');

  try {
    // WHY getTimeoutMs(): Use configurable timeout from --timeout flag
    const childArgs = [fixViewboxScript, svgPath, outputPath, '--force'];
    // WHY: --cdp-allow-remote is never handed down through the environment
    // (TRDD-UD8U4WOC), so a child attaching to the same remote browser needs it typed.
    // Likewise a typed --cdp-url: inherited only as SVG_BBOX_CDP_URL, it would lose to
    // SBB_BROWSER_WS in the child and attach to a different browser.
    if (typedFlags().cdpUrl && process.env.SVG_BBOX_CDP_URL) {
      childArgs.push('--cdp-url', process.env.SVG_BBOX_CDP_URL);
    }
    if (typedFlags().allowRemote) {
      childArgs.push('--cdp-allow-remote');
    }
    await execFilePromise('node', childArgs, {
      timeout: getTimeoutMs()
    });
    return outputPath;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    throw new SVGBBoxError(
      `Failed to regenerate viewBox for ${svgPath}: ${errorMessage}`,
      'VIEWBOX_REGENERATION_FAILED'
    );
  }
}

/**
 * Get aspect ratio for an SVG analysis
 * Returns { ratio, source, needsRegeneration }
 * - ratio: the calculated aspect ratio (width/height)
 * - source: where the ratio came from ('viewBox', 'attributes', or 'regenerated')
 * - needsRegeneration: true if viewBox needs to be regenerated
 * @param {SVGAnalysis} analysis - The SVG analysis object containing viewBox, width, height
 * @param {boolean} addMissingViewbox - Whether to regenerate missing viewBox
 * @returns {AspectRatioInfo}
 */
function getAspectRatioInfo(analysis, addMissingViewbox) {
  // Priority 1: Use viewBox if it exists
  if (analysis.viewBox && analysis.viewBox.width && analysis.viewBox.height) {
    return {
      ratio: analysis.viewBox.width / analysis.viewBox.height,
      source: 'viewBox',
      needsRegeneration: false
    };
  }

  // Priority 2: Use width/height attributes if they exist
  if (analysis.width && analysis.height) {
    return {
      ratio: analysis.width / analysis.height,
      source: 'attributes',
      needsRegeneration: false
    };
  }

  // Priority 3: Regenerate viewBox if:
  // - --add-missing-viewbox flag is set, OR
  // - No viewBox AND no width/height (mandatory regeneration)
  const mandatoryRegeneration = !analysis.viewBox && !analysis.width && !analysis.height;

  if (addMissingViewbox || mandatoryRegeneration) {
    return {
      ratio: null, // Will be calculated after regeneration
      source: 'regenerated',
      needsRegeneration: true,
      reason: mandatoryRegeneration ? 'mandatory' : 'flag'
    };
  }

  // If we get here, something is wrong - should not happen
  throw new ValidationError(
    'Cannot determine aspect ratio: no viewBox, no width/height attributes, and regeneration not enabled'
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// SINGLE COMPARISON
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Perform a single SVG comparison
 * Returns comparison result object
 * @param {string} svg1Path - Path to first SVG file
 * @param {string} svg2Path - Path to second SVG file
 * @param {ComparisonArgs} args - Comparison arguments
 * @param {import('puppeteer').Browser} browser - Puppeteer browser instance
 * @returns {Promise<ComparisonResult>}
 */
async function performSingleComparison(svg1Path, svg2Path, args, browser) {
  // SECURITY: Validate input SVG files with allowed directories
  const safeSvg1Path = validateFilePath(svg1Path, {
    requiredExtensions: ['.svg'],
    mustExist: true,
    allowedDirs: getAllowedDirs()
  });
  const safeSvg2Path = validateFilePath(svg2Path, {
    requiredExtensions: ['.svg'],
    mustExist: true,
    allowedDirs: getAllowedDirs()
  });

  // Set default output diff file if not provided
  let outDiff = args.outDiff;
  if (!outDiff) {
    const base1 = path.basename(svg1Path, path.extname(svg1Path));
    const base2 = path.basename(svg2Path, path.extname(svg2Path));
    outDiff = `${base1}_vs_${base2}_diff.png`;
  }

  if (args.verbose && !args.json) {
    console.log(`Comparing: ${safeSvg1Path} vs ${safeSvg2Path}`);
  }

  // ═══════════════════════════════════════════════════════════════════════
  // PHASE 1: Analyze SVGs and validate aspect ratios
  // ═══════════════════════════════════════════════════════════════════════

  // Analyze both SVGs
  let svgAnalysis1 = await analyzeSvg(safeSvg1Path, browser);
  let svgAnalysis2 = await analyzeSvg(safeSvg2Path, browser);

  // Ensure SVG analysis succeeded for both files
  if (!svgAnalysis1 || !svgAnalysis2) {
    throw new ValidationError('Failed to analyze one or both SVG files');
  }

  // Get aspect ratio info for both SVGs
  const ratioInfo1 = getAspectRatioInfo(svgAnalysis1, args.addMissingViewbox);
  const ratioInfo2 = getAspectRatioInfo(svgAnalysis2, args.addMissingViewbox);

  // Track which SVGs got regenerated (for cleanup later)
  let svg1PathToUse = safeSvg1Path;
  let svg2PathToUse = safeSvg2Path;
  const regeneratedFiles = [];

  // Regenerate viewBox if needed for SVG1
  if (ratioInfo1.needsRegeneration) {
    if (args.verbose && !args.json) {
      const reason =
        ratioInfo1.reason === 'mandatory'
          ? 'no viewBox and no width/height attributes'
          : '--add-missing-viewbox flag';
      printWarning(`SVG1 requires viewBox regeneration (${reason})`);
    }
    svg1PathToUse = await regenerateViewBox(safeSvg1Path);
    regeneratedFiles.push(svg1PathToUse);
    const newAnalysis1 = await analyzeSvg(svg1PathToUse, browser);
    if (!newAnalysis1) {
      throw new ValidationError('Failed to analyze regenerated SVG1');
    }
    svgAnalysis1 = newAnalysis1;
    ratioInfo1.ratio = getAspectRatioInfo(svgAnalysis1, false).ratio;
    if (args.verbose && !args.json) {
      printInfo(`SVG1 viewBox regenerated: ${svg1PathToUse}`);
    }
  }

  // Regenerate viewBox if needed for SVG2
  if (ratioInfo2.needsRegeneration) {
    if (args.verbose && !args.json) {
      const reason =
        ratioInfo2.reason === 'mandatory'
          ? 'no viewBox and no width/height attributes'
          : '--add-missing-viewbox flag';
      printWarning(`SVG2 requires viewBox regeneration (${reason})`);
    }
    svg2PathToUse = await regenerateViewBox(safeSvg2Path);
    regeneratedFiles.push(svg2PathToUse);
    const newAnalysis2 = await analyzeSvg(svg2PathToUse, browser);
    if (!newAnalysis2) {
      throw new ValidationError('Failed to analyze regenerated SVG2');
    }
    svgAnalysis2 = newAnalysis2;
    ratioInfo2.ratio = getAspectRatioInfo(svgAnalysis2, false).ratio;
    if (args.verbose && !args.json) {
      printInfo(`SVG2 viewBox regenerated: ${svg2PathToUse}`);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // PHASE 2: Validate aspect ratios
  // ═══════════════════════════════════════════════════════════════════════

  // At this point, ratios should be non-null after regeneration (if needed)
  const ratio1Value = ratioInfo1.ratio ?? 0;
  const ratio2Value = ratioInfo2.ratio ?? 0;
  const aspectRatioDiff = Math.abs(ratio1Value - ratio2Value);

  if (aspectRatioDiff > args.aspectRatioThreshold) {
    // CRITICAL: Aspect ratios differ beyond threshold
    // Comparison is meaningless - exit with 100% difference

    // Clean up regenerated files
    for (const file of regeneratedFiles) {
      try {
        fs.unlinkSync(file);
        // eslint-disable-next-line no-unused-vars
      } catch (_err) {
        // Ignore cleanup errors
      }
    }

    const ratio1 = ratio1Value.toFixed(6);
    const ratio2 = ratio2Value.toFixed(6);

    const message = `Images have different aspect ratios (${ratio1} vs ${ratio2}, difference: ${aspectRatioDiff.toFixed(6)} > threshold: ${args.aspectRatioThreshold}). Pixel-by-pixel comparison is meaningless. Returning 100% difference.`;

    if (args.json) {
      console.log(
        JSON.stringify(
          {
            svg1: svg1Path,
            svg2: svg2Path,
            aspectRatioMismatch: true,
            aspectRatio1: parseFloat(ratio1),
            aspectRatio2: parseFloat(ratio2),
            aspectRatioDiff,
            threshold: args.aspectRatioThreshold,
            diffPercentage: 100,
            message
          },
          null,
          2
        )
      );
      return {
        svg1: svg1Path,
        svg2: svg2Path,
        aspectRatioMismatch: true,
        diffPercentage: 100
      };
    } else {
      console.log('\n╔════════════════════════════════════════════════════════════════════════╗');
      console.log('║ ASPECT RATIO MISMATCH - COMPARISON ABORTED                             ║');
      console.log('╚════════════════════════════════════════════════════════════════════════╝\n');
      console.log(`  SVG 1:              ${svg1Path}`);
      console.log(`  Aspect ratio 1:     ${ratio1} (from ${ratioInfo1.source})`);
      console.log(`  SVG 2:              ${svg2Path}`);
      console.log(`  Aspect ratio 2:     ${ratio2} (from ${ratioInfo2.source})`);
      console.log(`  Difference:         ${aspectRatioDiff.toFixed(6)}`);
      console.log(`  Threshold:          ${args.aspectRatioThreshold}`);
      console.log(`\n  ${message}\n`);

      return {
        svg1: svg1Path,
        svg2: svg2Path,
        aspectRatioMismatch: true,
        diffPercentage: 100
      };
    }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // PHASE 3: Check preserveAspectRatio (warning only, not blocking)
  // ═══════════════════════════════════════════════════════════════════════

  if (
    svgAnalysis1.preserveAspectRatio &&
    svgAnalysis2.preserveAspectRatio &&
    svgAnalysis1.preserveAspectRatio !== svgAnalysis2.preserveAspectRatio
  ) {
    if (!args.json) {
      printWarning(
        `SVGs have different preserveAspectRatio attributes: "${svgAnalysis1.preserveAspectRatio}" vs "${svgAnalysis2.preserveAspectRatio}". This may affect rendering.`
      );
    }
  }

  // ═══════════════════════════════════════════════════════════════════════
  // PHASE 4: Continue with normal comparison
  // ═══════════════════════════════════════════════════════════════════════

  // Calculate render parameters
  const params = await calculateRenderParams(svg1PathToUse, svg2PathToUse, args, browser);

  // Render SVGs to PNG
  // BUGFIX: Ensure temp directory exists before rendering
  // Windows CI had race condition where directory creation wasn't complete before file writes
  const tempDir = path.join(process.cwd(), '.tmp-compare');
  if (!fs.existsSync(tempDir)) {
    fs.mkdirSync(tempDir, { recursive: true });
  }
  // Verify directory was created successfully
  if (!fs.existsSync(tempDir)) {
    throw new Error(`Failed to create temporary directory: ${tempDir}`);
  }

  const png1Path = path.join(
    tempDir,
    `svg1_${Date.now()}_${Math.random().toString(36).slice(2, 11)}.png`
  );
  const png2Path = path.join(
    tempDir,
    `svg2_${Date.now()}_${Math.random().toString(36).slice(2, 11)}.png`
  );

  try {
    await renderSvgToPng(svg1PathToUse, png1Path, params.svg1.width, params.svg1.height, browser);
    await renderSvgToPng(svg2PathToUse, png2Path, params.svg2.width, params.svg2.height, browser);

    // Compare images
    const result = await compareImages(png1Path, png2Path, outDiff, args.threshold);

    // Clean up temp PNG files
    fs.unlinkSync(png1Path);
    fs.unlinkSync(png2Path);

    // Clean up regenerated SVG files
    for (const file of regeneratedFiles) {
      try {
        fs.unlinkSync(file);
        // eslint-disable-next-line no-unused-vars
      } catch (_err) {
        // Ignore cleanup errors
      }
    }

    return {
      svg1: svg1Path,
      svg2: svg2Path,
      totalPixels: result.totalPixels,
      differentPixels: result.differentPixels,
      diffPercentage: parseFloat(result.diffPercentage),
      threshold: args.threshold,
      diffImage: outDiff,
      svgAnalysis1,
      svgAnalysis2
    };
  } catch (error) {
    // Clean up temp files on error
    try {
      if (fs.existsSync(png1Path)) {
        fs.unlinkSync(png1Path);
      }
      if (fs.existsSync(png2Path)) {
        fs.unlinkSync(png2Path);
      }
      // Clean up regenerated SVG files
      for (const file of regeneratedFiles) {
        try {
          if (fs.existsSync(file)) {
            fs.unlinkSync(file);
          }
          // eslint-disable-next-line no-unused-vars
        } catch (_err) {
          // Ignore cleanup errors
        }
      }
      // eslint-disable-next-line no-unused-vars
    } catch (_cleanupErr) {
      // Ignore cleanup errors
    }
    throw error;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// MAIN
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Main entry point for the sbb-compare CLI tool.
 * Parses command-line arguments, launches browser, and performs image comparison.
 * Supports single comparison mode and batch mode (via --batch flag).
 *
 * @returns {Promise<void>} Resolves when comparison is complete
 * @throws {ValidationError} If arguments are invalid or files don't exist
 * @throws {SecurityError} If file paths fail security validation
 * @throws {Error} If browser launch fails or comparison encounters errors
 *
 * @example
 * // CLI usage (single comparison):
 * // node sbb-compare.cjs input1.svg input2.svg --out-diff diff.png
 *
 * @example
 * // CLI usage (batch mode):
 * // node sbb-compare.cjs --batch pairs.txt --json
 */
async function main() {
  const args = parseArgs(process.argv);

  // WHY: Print banner early (respects --quiet and --json flags)
  printBanner('sbb-compare', { quiet: args.quiet, json: args.json });

  // WHY: Initialize module-level timeout from args (configurable via --timeout)
  MODULE_TIMEOUT_MS = args.timeout || BROWSER_TIMEOUT_MS;

  // WHY: Initialize module-level allowed directories from args
  // --trusted-mode allows ALL paths (disables all restrictions)
  // --allow-paths allows specific comma-separated directories
  if (args.trustedMode) {
    // WHY: Trusted mode disables all path restrictions
    MODULE_TRUSTED_MODE = true;
    if (args.verbose && !args.quiet) {
      printWarning('Trusted mode enabled - path restrictions disabled');
    }
  } else if (args.allowPaths) {
    // WHY: Parse comma-separated list of allowed directories
    const extraPaths = args.allowPaths
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    MODULE_ALLOWED_DIRS = [process.cwd(), ...extraPaths];
    if (args.verbose && !args.quiet) {
      printInfo(`Allowed paths: ${MODULE_ALLOWED_DIRS.join(', ')}`);
    }
  } else {
    // WHY: Default to CWD only (most secure)
    MODULE_ALLOWED_DIRS = [process.cwd()];
  }

  // Display version (but not in JSON mode, batch mode, or quiet mode)
  if (!args.json && !args.batch && !args.quiet) {
    printInfo(`sbb-compare v${getVersion()} | svg-bbox toolkit\n`);
  }

  let browser = null;
  /** @type {PinContext} Pinned temp files, deleted in the finally below. */
  const pin = { tempFiles: [] };
  try {
    // SECURITY: Launch browser with security args and configurable timeout
    // WHY launchOrConnect: production launches fresh Chromium; tests connect
    // to shared Chromium via $SBB_BROWSER_WS. See lib/puppeteer-utils.cjs.
    browser = await launchOrConnect({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
      timeout: MODULE_TIMEOUT_MS,
      protocolTimeout: PROTOCOL_TIMEOUT_MS
    });

    // BATCH MODE: Process multiple comparisons from file
    if (args.batch) {
      const pairs = readBatchFile(args.batch);

      if (args.verbose) {
        console.log(`Processing ${pairs.length} comparison pairs from ${args.batch}`);
      }

      const results = [];
      for (let i = 0; i < pairs.length; i++) {
        const pair = pairs[i];
        // Type guard: pairs[i] cannot be undefined due to loop condition
        if (!pair) continue;
        const { svg1, svg2 } = pair;

        if (args.verbose) {
          console.log(`[${i + 1}/${pairs.length}] Comparing ${svg1} vs ${svg2}`);
        }

        try {
          const result = await performFileComparison(svg1, svg2, args, browser);
          results.push(result);
        } catch (error) {
          // In batch mode, continue processing other pairs even if one fails
          const errorMessage = error instanceof Error ? error.message : String(error);
          results.push({
            svg1,
            svg2,
            error: errorMessage,
            failed: true
          });

          if (args.verbose) {
            console.error(`  Error: ${errorMessage}`);
          }
        }
      }

      // Clean up temp directory if it exists and is empty
      const tempDir = path.join(process.cwd(), '.tmp-compare');
      if (fs.existsSync(tempDir)) {
        try {
          fs.rmdirSync(tempDir);
        } catch (err) {
          // WHY: Log cleanup failures in verbose mode for debugging
          // WHY: Type guard for unknown error in catch block
          if (args.verbose) {
            const errMsg = err instanceof Error ? err.message : String(err);
            console.error('Cleanup failed:', errMsg);
          }
        }
      }

      // Output batch results as JSON
      console.log(
        JSON.stringify(
          {
            batchFile: args.batch,
            totalComparisons: pairs.length,
            successful: results.filter((r) => !('failed' in r && r.failed)).length,
            failed: results.filter((r) => 'failed' in r && r.failed).length,
            results
          },
          null,
          2
        )
      );

      // WHY (TRDD-HYW6HHP5): a failed pair used to leave the exit code at 0, so a
      // script saw success unless it read the JSON. Every pair is still processed;
      // pairs that only differ are results, not failures, and keep exit 0.
      if (results.some((r) => 'failed' in r && r.failed)) {
        process.exitCode = EXIT_CODES.COMPARISON_ERROR;
      }
      return;
    }

    // SINGLE COMPARISON MODE
    // Validate that file paths are provided
    if (!args.svg1 || !args.svg2) {
      throw new ValidationError('Both file paths are required for comparison (SVG or PNG)');
    }

    // Detect file types for verbose output
    const type1 = getFileType(args.svg1);
    const type2 = getFileType(args.svg2);
    const isAllSvg = type1 === 'svg' && type2 === 'svg';

    // WHY: Respect quiet mode - suppress verbose output in quiet mode
    if (args.verbose && !args.json && !args.quiet) {
      console.log('Starting comparison...');
      console.log(`File 1: ${args.svg1} (${type1})`);
      console.log(`File 2: ${args.svg2} (${type2})`);
      // Only show alignment/resolution for SVG vs SVG (they don't apply to PNG comparison)
      if (isAllSvg) {
        console.log(`Alignment: ${args.alignment}`);
        console.log(`Resolution: ${args.resolution}`);
      }
      console.log(`Threshold: ${args.threshold}/256`);
    }

    const result = await performFileComparison(args.svg1, args.svg2, args, browser, pin);

    // Clean up temp directory if it exists and is empty
    const tempDir = path.join(process.cwd(), '.tmp-compare');
    if (fs.existsSync(tempDir)) {
      try {
        fs.rmdirSync(tempDir);
      } catch (err) {
        // WHY: Log cleanup failures in verbose mode for debugging
        // WHY: Type guard for unknown error in catch block
        if (args.verbose) {
          const errMsg = err instanceof Error ? err.message : String(err);
          console.error('Cleanup failed:', errMsg);
        }
      }
    }

    // WHY: Determine exit code based on comparison result
    // 0 = files identical (0% difference)
    // 1 = files differ (>0% difference)
    // 2 = error (handled in catch block)
    const filesAreDifferent = result.diffPercentage > 0;
    const exitCode = filesAreDifferent ? EXIT_CODES.FILES_DIFFER : EXIT_CODES.SUCCESS;

    // Output results based on mode (JSON, quiet, or normal)
    if (args.quiet) {
      // WHY: Quiet mode - only output diff percentage (for scripting)
      console.log(result.diffPercentage);
      process.exitCode = exitCode;
      return;
    }

    if (args.json) {
      console.log(
        JSON.stringify(
          {
            svg1: result.svg1,
            svg2: result.svg2,
            totalPixels: result.totalPixels,
            differentPixels: result.differentPixels,
            diffPercentage: result.diffPercentage,
            threshold: result.threshold,
            diffImage: result.diffImage,
            // WHY: Include exit code in JSON output for scripting
            exitCode: exitCode,
            filesAreDifferent: filesAreDifferent
          },
          null,
          2
        )
      );
      process.exitCode = exitCode;
      return;
    }

    // Normal output mode
    console.log('\n╔════════════════════════════════════════════════════════════════════════╗');
    console.log('║ COMPARISON RESULTS                                                     ║');
    console.log('╚════════════════════════════════════════════════════════════════════════╝\n');
    console.log(`  File 1:             ${result.svg1}`);
    console.log(`  File 2:             ${result.svg2}`);

    // Check if we have full comparison results (not an aspect ratio mismatch)
    const totalPixels = result.totalPixels ?? 0;
    const differentPixels = result.differentPixels ?? 0;
    console.log(`  Total pixels:       ${totalPixels.toLocaleString()}`);
    console.log(`  Different pixels:   ${differentPixels.toLocaleString()}`);
    console.log(`  Difference:         ${result.diffPercentage}%`);
    console.log(`  Threshold:          ${result.threshold ?? args.threshold}/256`);
    console.log(`  Diff image:         ${result.diffImage ?? 'N/A'}\n`);

    // Generate HTML report only if we have full results (SVG analysis present for SVG comparisons)
    // For PNG-only comparisons, we skip the HTML report as it requires SVG-specific analysis
    if (result.diffImage && result.svgAnalysis1 && result.svgAnalysis2) {
      if (args.verbose) {
        console.log('Generating HTML report...');
      }
      // WHY pin.sideN (TRDD-HYW6HHP5): when a side was pinned, result.svgN holds a
      // display label, not a path. The report embeds the pinned temp file and links
      // the original input, which is not deleted.
      const htmlPath = await generateHtmlReport(
        pin.side1 ? pin.side1.contentPath : result.svg1,
        pin.side2 ? pin.side2.contentPath : result.svg2,
        result.diffImage,
        {
          totalPixels,
          differentPixels,
          diffPercentage: result.diffPercentage.toFixed(2)
        },
        args,
        result.svgAnalysis1,
        result.svgAnalysis2,
        { svg1: pin.side1, svg2: pin.side2 }
      );

      printSuccess(`HTML report: ${htmlPath}`);

      // Auto-open in browser (unless --no-html or --headless is set)
      // NOTE: HTML report is ALWAYS generated; these flags only suppress browser opening
      const suppressBrowser = args.noHtml || args.headless;
      if (!suppressBrowser) {
        if (args.verbose) {
          console.log('Opening HTML report in browser...');
        }
        const { openInChrome } = require('./browser-utils.cjs');
        const openResult = await openInChrome(htmlPath);
        // WHY: a failed open (no browser, SVG_BBOX_NO_OPEN=1, macOS open
        // exiting non-zero) used to be discarded silently (TRDD-60I023AM).
        if (!openResult.success) {
          console.error(`⚠️  ${openResult.error || 'Could not open the HTML report in a browser'}`);
        }
      } else if (args.verbose) {
        console.log('Skipping browser open (--no-html or --headless mode)');
      }
    }

    // WHY: Set exit code based on comparison result (0=identical, 1=differ)
    process.exitCode = exitCode;
  } catch (error) {
    // WHY: Set exit code 2 for errors (follows Unix diff convention)
    process.exitCode = EXIT_CODES.COMPARISON_ERROR;
    const errorMessage = error instanceof Error ? error.message : String(error);
    throw new SVGBBoxError(`Comparison failed: ${errorMessage}`, 'COMPARISON_FAILED');
  } finally {
    // WHY here (TRDD-HYW6HHP5): the pinned temp files must outlive the HTML report,
    // which embeds the pinned frame, and must still go on every return and error.
    removePinnedTempFiles(pin, args.verbose);
    // SECURITY: Ensure browser is always cleaned up
    // WHY safeShutdown: closes if launched, disconnects if connected to
    // shared Chromium (prevents tests from killing the shared instance).
    if (browser) {
      try {
        await safeShutdown(browser);
        // eslint-disable-next-line no-unused-vars
      } catch (_shutdownErr) {
        // Force kill if shutdown fails (only relevant in launch mode)
        const browserProcess = browser.process();
        if (browserProcess) {
          browserProcess.kill('SIGKILL');
        }
      }
    }
  }
}

// SECURITY: Run with CLI error handling
// WHY require.main guard: lets tests `require('./sbb-compare.cjs')` to call
// main() in-process without immediately running it.
// WHY the wrapper (TRDD-D4UTV1G9): runCLI() exits with getExitCode(error), which
// returns 1 for argument errors (thrown by parseArgs before main()'s try) and for
// the rewrapped comparison errors. 1 means "images differ", so every error is
// tagged with COMPARISON_ERROR (2).
if (require.main === module) {
  runCLI(async () => {
    try {
      await main();
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      throw Object.assign(error, { exitCode: EXIT_CODES.COMPARISON_ERROR });
    }
  });
}

// WHY bare main (not runCLI(main)): tests handle exit-code capture themselves.
// WHY the font-wait helpers are exported: tests/unit/sbb-compare-font-wait.test.js
// checks them without launching a browser (TRDD-HOVRENBA).
// WHY escapeHtml and toFileHref are exported: tests/integration/sbb-compare-html-escaping.test.js
// checks the & encoding directly, because a file name with & is rejected by the path
// validator and so cannot carry it into the report.
module.exports = {
  main,
  getFontTimeoutMs,
  svgMayAnimate,
  waitForFontsReady,
  waitForRenderSettle,
  escapeHtml,
  toFileHref
};
