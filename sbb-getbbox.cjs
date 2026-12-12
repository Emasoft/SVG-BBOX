#!/usr/bin/env node

/**
 * sbb-getbbox.cjs - SECURE VERSION
 *
 * CLI utility to compute visual bounding boxes for SVG files and elements
 * using canvas-based rasterization technique (not getBBox()).
 *
 * SECURITY FIXES:
 * - Path traversal prevention
 * - Command injection protection
 * - Input validation and sanitization
 * - File size limits
 * - Proper error handling
 * - Timeout handling
 * - Resource cleanup
 */

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

/**
 * Visual bounding box with x, y, width, height coordinates.
 * @typedef {Object} BBox
 * @property {number} x - X coordinate of the bounding box origin
 * @property {number} y - Y coordinate of the bounding box origin
 * @property {number} width - Width of the bounding box
 * @property {number} height - Height of the bounding box
 */

/**
 * Bounding box result that may contain an error message.
 * @typedef {Object} BBoxResult
 * @property {number} [x] - X coordinate of the bounding box origin
 * @property {number} [y] - Y coordinate of the bounding box origin
 * @property {number} [width] - Width of the bounding box
 * @property {number} [height] - Height of the bounding box
 * @property {string} [error] - Error message if bbox computation failed
 */

/**
 * Grid information for sprite sheet layout.
 * @typedef {Object} SpriteGrid
 * @property {number} rows - Number of rows in the grid
 * @property {number} cols - Number of columns in the grid
 * @property {number[]} xPositions - X positions of columns
 * @property {number[]} yPositions - Y positions of rows
 */

/**
 * Size statistics with uniformity metrics.
 * @typedef {Object} SpriteStats
 * @property {number} count - Total number of sprites detected
 * @property {{width: number, height: number}} avgSize - Average sprite size
 * @property {{widthCV: string, heightCV: string, areaCV: string}} uniformity - Coefficient of variation metrics
 * @property {boolean} hasCommonPattern - Whether sprites follow common naming patterns
 * @property {boolean} isGridArranged - Whether sprites are arranged in a grid
 */

/**
 * Individual sprite information.
 * @typedef {Object} SpriteEntry
 * @property {string} id - Sprite element ID
 * @property {string} tag - SVG tag name of the sprite element
 */

/**
 * Sprite sheet detection result.
 * @typedef {Object} SpriteInfo
 * @property {boolean} isSprite - Whether the SVG is detected as a sprite sheet
 * @property {SpriteEntry[]} sprites - Array of detected sprites
 * @property {SpriteGrid|null} grid - Grid layout information if detected
 * @property {SpriteStats} [stats] - Statistics about detected sprites
 */

/**
 * Result of bbox computation for a file.
 * @typedef {Object} BBoxFileResult
 * @property {string} filename - Base name of the processed file
 * @property {string} path - Full path to the processed file
 * @property {Object<string, BBoxResult>} results - Map of element IDs to their bboxes
 * @property {SpriteInfo} [spriteInfo] - Sprite sheet info if detected
 */

/**
 * Entry from a list file specifying an SVG to process.
 * @typedef {Object} ListEntry
 * @property {string} path - Path to the SVG file
 * @property {string[]} ids - Element IDs to compute bboxes for
 * @property {boolean} ignoreViewBox - Whether to ignore viewBox clipping
 */

/**
 * Progress indicator interface.
 * @typedef {Object} ProgressIndicator
 * @property {function(string): void} update - Update progress message
 * @property {function(string): void} done - Complete progress with final message
 */

/**
 * Parsed CLI arguments.
 * @typedef {Object} ParsedArgs
 * @property {string[]} positional - Positional arguments
 * @property {Object<string, string|boolean|null>} flags - Flag values
 */

/**
 * CLI options for bbox computation.
 * @typedef {Object} CLIOptions
 * @property {boolean} ignoreViewBox - Whether to ignore viewBox clipping
 * @property {boolean} spriteMode - Whether to auto-detect sprite sheets
 * @property {string|null} jsonOutput - Path to save JSON output, or null for console
 * @property {boolean} quiet - Minimal output mode - only prints bbox values
 * @property {boolean} verbose - Show detailed progress information
 */

const fs = require('fs');
const path = require('path');
const {
  BROWSER_TIMEOUT_MS,
  FONT_TIMEOUT_MS,
  PROTOCOL_TIMEOUT_MS
} = require('./config/timeouts.cjs');
// WHY launchOrConnect/safeShutdown: see sbb-extract.cjs / lib/puppeteer-utils.cjs.
// Connects to shared Chromium when $SBB_BROWSER_WS is set (test runs);
// launches fresh Chromium otherwise (end-user CLI invocations).
const { launchOrConnect, safeShutdown } = require('./lib/puppeteer-utils.cjs');

// Import security utilities
const {
  validateFilePath,
  readSVGFileSafe,
  sanitizeSVGContent,
  ValidationError,
  FileSystemError
} = require('./lib/security-utils.cjs');

// Import CLI utilities including shared JSON output function
// WHY: writeJSONOutput centralizes JSON output handling (DRY principle)
// DO NOT: Implement custom saveJSON - use writeJSONOutput instead
// NOTE: printSuccess removed - writeJSONOutput handles success feedback internally
const {
  runCLI,
  createArgParser,
  parseFrameNumberFlag,
  printBanner,
  printError,
  printInfo,
  createProgress,
  writeJSONOutput
} = require('./lib/cli-utils.cjs');

// FBF.SVG (Frame-By-Frame SVG, https://github.com/Emasoft/svg2fbf) helper.
// Used by --fbf-frame N to pin PROSKENION to a specific frame so the
// resulting bbox describes that frame instead of the full PROSKENION
// boundary the SMIL timeline would visit across all frames.
const { extractFbfFrame } = require('./lib/fbf.cjs');

// ============================================================================
// CONSTANTS
// ============================================================================

/** Puppeteer launch options */
const PUPPETEER_OPTIONS = {
  headless: true,
  args: ['--no-sandbox', '--disable-setuid-sandbox'],
  timeout: BROWSER_TIMEOUT_MS,
  // WHY protocolTimeout: see config/timeouts.cjs (PROTOCOL_TIMEOUT_MS).
  // Default 30s for CDP RPC calls is too short under parallel test load.
  protocolTimeout: PROTOCOL_TIMEOUT_MS
};

// ============================================================================
// ARGUMENT PARSING (using new CLI utilities)
// ============================================================================

const argParser = createArgParser({
  name: 'sbb-getbbox',
  description: 'Compute visual bounding boxes for SVG files and elements',
  tagline: 'Compute the true visual bounding box of an SVG file or any element inside it.',
  longDescription:
    'Renders the SVG with headless Chromium and reads the rendered geometry — ' +
    'so the bbox accounts for stroke width, filters, transforms, clipping, and ' +
    'every other property that affects the actual painted pixels. Single files, ' +
    'whole directories, and explicit file lists are all supported. FBF.SVG ' +
    '(Frame-By-Frame SVG, the format produced by svg2fbf) is recognised ' +
    'natively — pin a specific frame with --fbf-frame.',
  usage: [
    'sbb-getbbox <svg-file> [object-ids...] [options]',
    'sbb-getbbox --dir <directory> [--filter <regex>] [options]',
    'sbb-getbbox --list <txt-file> [options]'
  ],
  examples: [
    {
      title: 'Bounding box of the whole drawing:',
      command: 'sbb-getbbox logo.svg'
    },
    {
      title: 'Bbox of one element by id (any number of ids accepted):',
      command: 'sbb-getbbox icons.svg star arrow'
    },
    {
      title: 'Process every .svg in a directory and emit JSON:',
      command: 'sbb-getbbox --dir ./icons --json -'
    },
    {
      title: 'Auto-detect a sprite sheet and split each glyph:',
      command: 'sbb-getbbox sprites.svg --sprite'
    },
    {
      title: 'Pin frame 12 of an FBF.SVG before measuring:',
      command: 'sbb-getbbox animation.fbf.svg --fbf-frame 12'
    }
  ],
  flags: [
    {
      name: 'ignore-vbox',
      description:
        'Compute the FULL drawing bbox even when content extends past the SVG ' +
        'viewBox (otherwise the viewBox is the clip).',
      type: 'boolean'
    },
    {
      name: 'sprite',
      alias: 's',
      description:
        'Auto-detect a sprite sheet and process every sprite. Detection ' +
        'requires one of: 3+ direct children in the root <svg> with similar ' +
        'sizes (CV < 0.3), common ID prefixes (icon-, sprite-, symbol-, glyph-), ' +
        'or a grid arrangement. Combine with --ignore-vbox if individual ' +
        'sprites extend beyond the parent viewBox. Single file only: an ' +
        'error with --dir or --list.',
      type: 'boolean'
    },
    {
      name: 'dir',
      alias: 'd',
      valueLabel: '<directory>',
      description:
        'Batch-process every .svg file inside <directory>. Combine with ' +
        '--filter to narrow the set.',
      type: 'string'
    },
    {
      name: 'filter',
      alias: 'f',
      valueLabel: '<regex>',
      description: 'Filter --dir entries by regex (matched against the basename).',
      type: 'string'
    },
    {
      name: 'list',
      alias: 'l',
      valueLabel: '<list.txt>',
      description:
        'Read SVG paths from a UTF-8 text file, one path per line, each ' +
        'optionally followed by element ids and --ignore-vbox. Lines ' +
        'starting with # are comments; empty lines are ignored.',
      type: 'string'
    },
    {
      name: 'json',
      alias: 'j',
      valueLabel: '[path|-]',
      description:
        'Emit JSON instead of human-readable text. With no value the JSON is ' +
        'saved in the current directory as <name>-bbox-<UTC timestamp>.json, ' +
        'where <name> is the input file, --dir folder or --list file without ' +
        'its extension; with a path the report is saved there; with a single ' +
        'dash (-) JSON is written to stdout.',
      type: 'optional-string'
    },
    {
      name: 'quiet',
      alias: 'q',
      description: 'Minimal output — print only the bounding-box values.',
      type: 'boolean'
    },
    {
      name: 'verbose',
      alias: 'V',
      description: 'Show detailed progress information for long batch runs.',
      type: 'boolean'
    },
    {
      name: 'fbf-frame',
      valueLabel: '<N>',
      description:
        'FBF.SVG only: pin frame N (1-based) before measuring. The PROSKENION ' +
        '<use> is rewritten to #FRAMEnnnnn and its <animate> dropped, so the ' +
        'bbox describes that exact frame instead of the union across the ' +
        'entire SMIL timeline. Single file only: an error with --dir or --list.',
      // WHY type string (TRDD-HYW6HHP5): main() parses it with parseFrameNumberFlag;
      // type number would let parseFloat read "7,23" as 7.
      type: 'string'
    }
  ],
  batch: {
    flag: '--list',
    argLabel: '<list.txt>',
    formatBody:
      'A UTF-8 text file with one SVG path per line, optionally followed by ' +
      'element ids and --ignore-vbox, separated by whitespace (e.g. ' +
      '"icons.svg star arrow --ignore-vbox"). Lines starting with # ' +
      'are comments; empty lines are ignored. Both relative paths (resolved ' +
      'from the CWD) and absolute paths are accepted. The --dir flag is the ' +
      'sibling form for "every file in a folder".',
    examples: [
      'sbb-getbbox --list inputs.txt --json -',
      'sbb-getbbox --dir ./assets --filter "icon-.*\\.svg$"'
    ]
  },
  fbf: {
    flags: [
      {
        flag: '--fbf-frame <N>',
        description:
          'Pin frame N (1-based) of an FBF.SVG so the bbox describes that ' +
          'specific frame, not the union across the SMIL timeline.'
      }
    ]
  },
  // WHY (TRDD-K315E61S): these rows are the codes measured on this tool; errors thrown into runCLI exit through getExitCode() (lib/cli-utils.cjs), so the old "2 = file not found" row was never true.
  exitCodes: [
    [0, 'Success'],
    [1, 'Invalid or unknown flag, or runtime error'],
    [
      10,
      'Invalid argument, e.g. an input path outside the allowed directories, or ' +
        '--sprite/--fbf-frame with --dir/--list'
    ],
    [20, 'Input file not found']
  ],
  minPositional: 0,
  maxPositional: Infinity
});

// ============================================================================
// SVG ATTRIBUTE REPAIR
// ============================================================================

/**
 * Repair missing SVG attributes using visual bbox.
 * Uses safer string manipulation with proper escaping.
 *
 * @param {string} svgMarkup - SVG markup string
 * @param {BBox|null} bbox - Visual bbox {x, y, width, height}
 * @returns {string} Repaired SVG markup
 */
function repairSvgAttributes(svgMarkup, bbox) {
  // Parse SVG to extract root element
  const svgMatch = svgMarkup.match(/<svg([^>]*)>/);
  if (!svgMatch) {
    return svgMarkup;
  }

  // WHY: svgMatch[1] may be undefined if the regex didn't capture anything
  // WHY: a self-closing <svg/> captures its trailing "/" into svgMatch[1]; strip it
  // here and re-add it at the end, or the appended attributes land after the "/".
  const selfClosing = /\/\s*$/.test(svgMatch[1] || '');
  const attrs = (svgMatch[1] || '').replace(/\/\s*$/, '');
  const hasViewBox = /viewBox\s*=/.test(attrs);
  const hasWidth = /\swidth\s*=/.test(attrs);
  const hasHeight = /\sheight\s*=/.test(attrs);
  const hasPreserveAspectRatio = /preserveAspectRatio\s*=/.test(attrs);

  if (hasViewBox && hasWidth && hasHeight && hasPreserveAspectRatio) {
    return svgMarkup; // All attributes present
  }

  // Build repaired attributes (properly escaped)
  let newAttrs = attrs;

  if (!hasViewBox && bbox) {
    // Ensure numeric values (prevent injection)
    const x = Number(bbox.x) || 0;
    const y = Number(bbox.y) || 0;
    const w = Number(bbox.width) || 0;
    const h = Number(bbox.height) || 0;
    newAttrs += ` viewBox="${x} ${y} ${w} ${h}"`;
  }

  if (!hasWidth && bbox) {
    const w = Number(bbox.width) || 0;
    newAttrs += ` width="${w}"`;
  }

  if (!hasHeight && bbox) {
    const h = Number(bbox.height) || 0;
    newAttrs += ` height="${h}"`;
  }

  if (!hasPreserveAspectRatio) {
    newAttrs += ' preserveAspectRatio="xMidYMid meet"';
  }

  return svgMarkup.replace(/<svg([^>]*)>/, `<svg${newAttrs}${selfClosing ? '/' : ''}>`);
}

// ============================================================================
// SPRITE SHEET DETECTION & ANALYSIS
// ============================================================================

/**
 * Detect if SVG is likely a sprite sheet and extract sprite information.
 *
 * @param {import('puppeteer').Page} page - Puppeteer page with loaded SVG
 * @returns {Promise<SpriteInfo>} Sprite sheet detection result
 */
async function detectSpriteSheet(page) {
  const result = await page.evaluate(() => {
    /* eslint-disable no-undef */
    const rootSvg = document.querySelector('svg');
    if (!rootSvg) {
      return { isSprite: false, sprites: [], grid: null };
    }

    // Get all potential sprite elements (excluding defs, style, script, etc.)
    const children = Array.from(rootSvg.children).filter((el) => {
      const tag = el.tagName.toLowerCase();
      return (
        tag !== 'defs' &&
        tag !== 'style' &&
        tag !== 'script' &&
        tag !== 'title' &&
        tag !== 'desc' &&
        tag !== 'metadata'
      );
    });

    if (children.length < 3) {
      return { isSprite: false, sprites: [], grid: null };
    }

    // Collect sprite candidates with their visual properties
    const sprites = [];
    for (const child of children) {
      /** @type {string} */
      const id = child.id || `auto_${child.tagName}_${sprites.length}`;
      // Type guard: getBBox exists on SVGGraphicsElement
      /** @type {DOMRect | null} */
      let bbox = null;
      try {
        // Cast to any to access getBBox which exists on SVG elements
        bbox = /** @type {any} */ (child).getBBox ? /** @type {any} */ (child).getBBox() : null;
      } catch {
        bbox = null;
      }

      if (bbox && bbox.width > 0 && bbox.height > 0) {
        sprites.push({
          id,
          tag: child.tagName.toLowerCase(),
          x: bbox.x,
          y: bbox.y,
          width: bbox.width,
          height: bbox.height,
          hasId: !!child.id
        });
      }
    }

    if (sprites.length < 3) {
      return { isSprite: false, sprites: [], grid: null };
    }

    // Analyze sprite characteristics
    const widths = sprites.map((s) => s.width);
    const heights = sprites.map((s) => s.height);
    const areas = sprites.map((s) => s.width * s.height);

    const avgWidth = widths.reduce((a, b) => a + b, 0) / widths.length;
    const avgHeight = heights.reduce((a, b) => a + b, 0) / heights.length;
    const avgArea = areas.reduce((a, b) => a + b, 0) / areas.length;

    // Calculate standard deviations
    const widthStdDev = Math.sqrt(
      widths.reduce((sum, w) => sum + Math.pow(w - avgWidth, 2), 0) / widths.length
    );
    const heightStdDev = Math.sqrt(
      heights.reduce((sum, h) => sum + Math.pow(h - avgHeight, 2), 0) / heights.length
    );
    const areaStdDev = Math.sqrt(
      areas.reduce((sum, a) => sum + Math.pow(a - avgArea, 2), 0) / areas.length
    );

    // Coefficient of variation (lower = more uniform)
    const widthCV = widthStdDev / avgWidth;
    const heightCV = heightStdDev / avgHeight;
    const areaCV = areaStdDev / avgArea;

    // Check for common ID patterns in sprite sheets
    const idPatterns = [
      /^icon[-_]/i,
      /^sprite[-_]/i,
      /^symbol[-_]/i,
      /^glyph[-_]/i,
      /[-_]\d+$/,
      /^\d+$/
    ];

    const hasCommonPattern =
      sprites.filter((s) => s.hasId && idPatterns.some((p) => p.test(s.id))).length /
        sprites.length >
      0.5;

    // Detect grid arrangement
    const xPositions = [...new Set(sprites.map((s) => Math.round(s.x)))].sort((a, b) => a - b);
    const yPositions = [...new Set(sprites.map((s) => Math.round(s.y)))].sort((a, b) => a - b);

    const isGridArranged = xPositions.length >= 2 && yPositions.length >= 2;

    // Decision criteria for sprite sheet detection
    const isSpriteSheet =
      // Uniform sizes (CV < 0.3 means sizes are quite similar)
      (widthCV < 0.3 && heightCV < 0.3) ||
      areaCV < 0.3 ||
      // Common naming pattern
      hasCommonPattern ||
      // Grid arrangement
      isGridArranged;

    return {
      isSprite: isSpriteSheet,
      sprites: sprites.map((s) => ({ id: s.id, tag: s.tag })),
      grid: isGridArranged
        ? {
            rows: yPositions.length,
            cols: xPositions.length,
            xPositions,
            yPositions
          }
        : null,
      stats: {
        count: sprites.length,
        avgSize: { width: avgWidth, height: avgHeight },
        uniformity: {
          widthCV: widthCV.toFixed(3),
          heightCV: heightCV.toFixed(3),
          areaCV: areaCV.toFixed(3)
        },
        hasCommonPattern,
        isGridArranged
      }
    };
    /* eslint-enable no-undef */
  });
  return result;
}

// ============================================================================
// BBOX COMPUTATION (with security enhancements)
// ============================================================================

/**
 * Compute bbox for SVG file and optional object IDs.
 * SECURE: Uses file validation, size limits, timeouts, and sanitization.
 *
 * @param {string} svgPath - Path to SVG file
 * @param {string[]} objectIds - Array of object IDs (empty = whole content)
 * @param {boolean} ignoreViewBox - Compute full drawing bbox
 * @param {boolean} spriteMode - Auto-detect and process as sprite sheet
 * @param {Object} [outputOptions] - Output options for quiet/verbose modes
 * @param {boolean} [outputOptions.quiet] - Minimal output mode
 * @param {boolean} [outputOptions.verbose] - Show detailed progress
 * @param {number|null} [outputOptions.fbfFrame] - 1-based FBF.SVG frame number to pin before computation
 * @returns {Promise<BBoxFileResult>} Computation result with bboxes
 * @throws {ValidationError} If svgPath is invalid, contains path traversal, or doesn't have .svg extension
 * @throws {FileSystemError} If SVG file cannot be read, exceeds size limit, or SvgVisualBBox.js is missing
 * @throws {Error} If browser fails to launch, page times out, or SVG content is invalid
 */
async function computeBBox(
  svgPath,
  objectIds = [],
  ignoreViewBox = false,
  spriteMode = false,
  outputOptions = {}
) {
  const { quiet = false, verbose = false, fbfFrame = null } = outputOptions;
  // SECURITY: Validate file path (prevents path traversal)
  const safePath = validateFilePath(svgPath, {
    requiredExtensions: ['.svg'],
    mustExist: true
  });

  // SECURITY: Read SVG with size limit and validation
  let svgContent = readSVGFileSafe(safePath);

  // FBF.SVG: pin a specific frame BEFORE sanitization so the helper
  // sees the original PROSKENION/animate structure as authored. The
  // pinned SVG is still a normal SVG, so sanitization and the rest of
  // the pipeline work unchanged.
  if (typeof fbfFrame === 'number' && fbfFrame >= 1) {
    const pinned = extractFbfFrame(svgContent, fbfFrame);
    svgContent = pinned.svg;
    if (verbose && !quiet) {
      printInfo(
        `FBF: pinned frame ${pinned.frameNumber} (#${pinned.frameId}) of ${pinned.totalFrames}`
      );
    }
  }

  // SECURITY: Sanitize SVG content (remove scripts, event handlers)
  const sanitizedSvg = sanitizeSVGContent(svgContent);

  let browser = null;
  /** @type {import('puppeteer').Page | null} */
  let page = null;
  try {
    browser = await launchOrConnect(PUPPETEER_OPTIONS);
    page = await browser.newPage();

    // SECURITY: Set page timeout
    page.setDefaultTimeout(BROWSER_TIMEOUT_MS);
    page.setDefaultNavigationTimeout(BROWSER_TIMEOUT_MS);

    // Create HTML with sanitized SVG
    // NOTE: CSP removed - it was blocking SvgVisualBBox.js functionality
    // For security in production, consider using a more permissive CSP or
    // injecting the library code inline instead of via addScriptTag()
    const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <!-- CONSISTENCY FIX 2026-01-06: No CSS styling - match sbb-fix-viewbox.cjs exactly -->
  <!-- Previously had padding and display:block which affected bbox calculations -->
</head>
<body>
${sanitizedSvg}
</body>
</html>
    `;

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

    // Detect sprite sheet if in sprite mode
    /** @type {SpriteInfo|null} */
    let spriteInfo = null;
    if (spriteMode && objectIds.length === 0) {
      spriteInfo = await detectSpriteSheet(page);

      if (spriteInfo.isSprite && spriteInfo.stats) {
        // Automatically use all detected sprites as object IDs
        objectIds = spriteInfo.sprites
          .map((s) => s.id)
          .filter((id) => id && !id.startsWith('auto_'));

        // If no named sprites, use auto-generated IDs
        if (objectIds.length === 0) {
          objectIds = spriteInfo.sprites.map((s) => s.id);
        }

        // WHY: Sprite info is informational, suppress in quiet mode
        if (!quiet) {
          printInfo('Sprite sheet detected!');
          printInfo(`  Sprites: ${spriteInfo.stats.count}`);
          if (spriteInfo.grid) {
            printInfo(`  Grid: ${spriteInfo.grid.rows} rows × ${spriteInfo.grid.cols} cols`);
          }
          printInfo(
            `  Avg size: ${spriteInfo.stats.avgSize.width.toFixed(1)} × ${spriteInfo.stats.avgSize.height.toFixed(1)}`
          );
          printInfo(`  Computing bbox for ${objectIds.length} sprites...\n`);

          // WHY: verbose mode shows additional detection criteria details
          if (verbose) {
            printInfo(`  Detection details:`);
            printInfo(
              `    Size uniformity (CV): width=${spriteInfo.stats.uniformity.widthCV}, height=${spriteInfo.stats.uniformity.heightCV}, area=${spriteInfo.stats.uniformity.areaCV}`
            );
            printInfo(`    Common ID pattern: ${spriteInfo.stats.hasCommonPattern ? 'yes' : 'no'}`);
            printInfo(`    Grid arranged: ${spriteInfo.stats.isGridArranged ? 'yes' : 'no'}`);
          }
        }
      }
    }

    const mode = ignoreViewBox ? 'unclipped' : 'clipped';

    // Compute bboxes
    /** @type {Record<string, BBoxResult>} */
    const results = await page.evaluate(
      async (objectIds, mode) => {
        /* eslint-disable no-undef */
        const SvgVisualBBox = window.SvgVisualBBox;
        if (!SvgVisualBBox) {
          throw new Error('SvgVisualBBox library not loaded');
        }

        const rootSvg = document.querySelector('svg');
        if (!rootSvg) {
          throw new Error('No <svg> element found');
        }

        /** @type {Record<string, {x?: number, y?: number, width?: number, height?: number, error?: string}>} */
        const output = {};
        const options = { mode, coarseFactor: 3, fineFactor: 24, useLayoutScale: true };

        // BBOX ROUNDING (TRDD-HYW6HHP5; replaces the IDEMPOTENCY FIX of 2026-01-06)
        // WHY ROUND AT ALL: absorbs sub-pixel variations (~0.01-0.2 units) from text
        // rendering differences, so repeated runs give the same numbers.
        // WHY 0.5 AND NOT 0.1: rounding to 0.1 oscillated at boundaries; the 0.5 grid absorbs them.
        // EDGES ARE ROUNDED OUTWARD: left/top floored and right/bottom ceiled to the 0.5 grid,
        // width = right - left, height = bottom - top.
        // WHY: the old code floored x,y and ceiled width,height independently, so the
        // right/bottom edge (x + width) could fall short of the drawing: x 10.4 → 10 and
        // width 50.4 → 50.5 gave right 60.5 < 60.8.
        // MATCHES a fresh sbb-fix-viewbox pass only. sbb-fix-viewbox --force may keep an old
        // viewBox edge up to 0.5 outside the fresh one (its hysteresis rule), and this tool
        // has no such rule, so on a --force output the two can differ by 0.5 per edge.
        const floorHalf = (/** @type {number} */ v) => Math.floor(v * 2) / 2;
        const ceilHalf = (/** @type {number} */ v) => Math.ceil(v * 2) / 2;

        // If no object IDs specified, compute whole content bbox
        // CONSISTENCY FIX 2026-01-06: Use getSvgElementVisibleAndFullBBoxes().full
        // to match sbb-fix-viewbox algorithm. Previously used getSvgElementsUnionVisualBBox
        // which produced different results, causing 1-2% visual differences between tools.
        if (objectIds.length === 0) {
          const both = await SvgVisualBBox.getSvgElementVisibleAndFullBBoxes(rootSvg, options);
          if (!both.full) {
            output['WHOLE CONTENT'] = { error: 'No visible pixels' };
          } else {
            const bbox = both.full;
            output['WHOLE CONTENT'] = {
              x: floorHalf(bbox.x),
              y: floorHalf(bbox.y),
              width: ceilHalf(bbox.x + bbox.width) - floorHalf(bbox.x),
              height: ceilHalf(bbox.y + bbox.height) - floorHalf(bbox.y)
            };
          }
        } else {
          // Compute bbox for each object ID
          for (const id of objectIds) {
            const element = rootSvg.ownerDocument.getElementById(id);
            if (!element) {
              output[id] = { error: 'Element not found' };
              continue;
            }

            const bbox = await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive(
              element,
              options
            );
            if (bbox) {
              output[id] = {
                x: floorHalf(bbox.x),
                y: floorHalf(bbox.y),
                width: ceilHalf(bbox.x + bbox.width) - floorHalf(bbox.x),
                height: ceilHalf(bbox.y + bbox.height) - floorHalf(bbox.y)
              };
            } else {
              output[id] = { error: 'No visible pixels' };
            }
          }
        }

        /* eslint-enable no-undef */
        return output;
      },
      objectIds,
      mode
    );

    /** @type {BBoxFileResult} */
    const result = {
      filename: path.basename(safePath),
      path: safePath,
      results,
      // WHY: spriteInfo is only included when sprite detection was performed
      ...(spriteInfo ? { spriteInfo } : {})
    };

    return result;
  } finally {
    // SECURITY: Ensure browser is always cleaned up
    // WHY safeShutdown: closes if launched, disconnects if connected to
    // shared Chromium (prevents tests from killing the shared instance).
    if (browser) {
      try {
        await safeShutdown(browser, page || undefined);
      } catch {
        // Force kill if shutdown fails (only relevant in launch mode)
        // WHY: Store process reference to avoid calling browser.process() twice
        const browserProcess = browser.process();
        if (browserProcess) {
          browserProcess.kill('SIGKILL');
        }
      }
    }
  }
}

// ============================================================================
// DIRECTORY PROCESSING (with security enhancements)
// ============================================================================

/**
 * Process all SVG files in a directory.
 * SECURE: Validates directory path and regex pattern.
 *
 * @param {string} dirPath - Directory path
 * @param {string|null} filterRegex - Regex pattern to filter filenames
 * @param {boolean} ignoreViewBox - Compute full drawing bbox
 * @param {Object} [outputOptions] - Output options for quiet/verbose modes
 * @param {boolean} [outputOptions.quiet] - Minimal output mode
 * @param {boolean} [outputOptions.verbose] - Show detailed progress
 * @returns {Promise<BBoxFileResult[]>} Array of file results with bboxes
 * @throws {ValidationError} If dirPath is invalid, doesn't exist, is not a directory, or filterRegex is invalid
 */
async function processDirectory(
  dirPath,
  filterRegex = null,
  ignoreViewBox = false,
  outputOptions = {}
) {
  const { quiet = false, verbose = false } = outputOptions;
  // SECURITY: Validate directory path
  const safeDir = validateFilePath(dirPath, {
    mustExist: true
  });

  // Verify it's actually a directory
  if (!fs.statSync(safeDir).isDirectory()) {
    throw new ValidationError('Path is not a directory', { path: safeDir });
  }

  const files = fs.readdirSync(safeDir);
  const svgFiles = files.filter((f) => f.endsWith('.svg'));

  let filtered = svgFiles;
  if (filterRegex) {
    try {
      const regex = new RegExp(filterRegex);
      filtered = svgFiles.filter((f) => regex.test(f));
    } catch (err) {
      // WHY: err is of type unknown in catch blocks, use type guard
      const message = err instanceof Error ? err.message : String(err);
      throw new ValidationError(`Invalid regex pattern: ${message}`, { pattern: filterRegex });
    }
  }

  /** @type {BBoxFileResult[]} */
  const results = [];

  // WHY: Progress indicator is informational, suppress in quiet mode
  // WHY: Cast to ProgressIndicator since createProgress returns Object type
  const progress = quiet
    ? null
    : /** @type {ProgressIndicator} */ (createProgress(`Processing ${filtered.length} files`));

  // WHY: verbose mode shows file count before processing
  if (verbose && !quiet) {
    printInfo(`Found ${filtered.length} SVG files in ${safeDir}`);
  }

  for (let i = 0; i < filtered.length; i++) {
    const file = /** @type {string} */ (filtered[i]);
    const filePath = path.join(safeDir, file);

    if (progress) {
      progress.update(`${i + 1}/${filtered.length} - ${file}`);
    }

    try {
      // WHY: Validate input file exists before attempting bbox computation
      // Directory listing might be stale or file could have been deleted
      if (!fs.existsSync(filePath)) {
        throw new ValidationError(`Input file not found: ${filePath}`);
      }

      const result = await computeBBox(filePath, [], ignoreViewBox, false, { quiet, verbose });
      results.push(result);
    } catch (err) {
      // WHY: err is of type unknown in catch blocks, use type guard
      const message = err instanceof Error ? err.message : String(err);
      // WHY: Errors should always be printed, even in quiet mode
      printError(`Failed to process ${file}: ${message}`);
      // WHY: results must be a Record<string, BBoxResult>, so wrap error in a special key
      results.push({
        filename: file,
        path: filePath,
        results: { 'WHOLE CONTENT': { error: message } }
      });
    }
  }

  if (progress) {
    progress.done(`Processed ${filtered.length} files`);
  }
  return results;
}

// ============================================================================
// LIST FILE PROCESSING (with security enhancements)
// ============================================================================

/**
 * Parse list file and extract entries.
 * SECURE: Validates file path, handles errors gracefully.
 *
 * @param {string} listPath - Path to list file
 * @returns {ListEntry[]} Array of parsed entries
 */
function parseListFile(listPath) {
  // SECURITY: Validate list file path
  const safePath = validateFilePath(listPath, {
    mustExist: true
  });

  const content = fs.readFileSync(safePath, 'utf8');
  const lines = content.split('\n');
  /** @type {ListEntry[]} */
  const entries = [];

  for (let lineNum = 0; lineNum < lines.length; lineNum++) {
    const line = lines[lineNum];
    // WHY: line could be undefined if lineNum exceeds array bounds
    if (line === undefined) {
      continue;
    }
    const trimmed = line.trim();

    // Skip empty lines and comments
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const tokens = trimmed.split(/\s+/);
    if (tokens.length === 0) {
      continue;
    }

    const svgPath = tokens[0];
    // WHY: tokens[0] could be undefined if array is empty
    if (!svgPath) {
      continue;
    }

    // SECURITY: Basic validation of path (full validation happens during processing)
    if (svgPath.includes('\0')) {
      printError(`Line ${lineNum + 1}: Invalid path (null byte detected)`);
      continue;
    }

    const rest = tokens.slice(1);
    /** @type {ListEntry} */
    const entry = {
      path: svgPath,
      ids: /** @type {string[]} */ ([]),
      ignoreViewBox: false
    };

    // Parse remaining tokens
    for (const token of rest) {
      if (token === '--ignore-vbox' || token === '--ignore-viewbox') {
        entry.ignoreViewBox = true;
      } else if (!token.startsWith('-')) {
        entry.ids.push(token);
      }
    }

    entries.push(entry);
  }

  // WHY: Handle empty list files after filtering
  // Empty files should fail early with a clear message
  if (entries.length === 0) {
    throw new ValidationError(`No valid entries found in list file: ${listPath}`);
  }

  return entries;
}

/**
 * Process list file.
 * SECURE: Handles errors for each entry independently.
 *
 * @param {string} listPath - Path to list file
 * @param {Object} [outputOptions] - Output options for quiet/verbose modes
 * @param {boolean} [outputOptions.quiet] - Minimal output mode
 * @param {boolean} [outputOptions.verbose] - Show detailed progress
 * @returns {Promise<BBoxFileResult[]>} Array of file results with bboxes
 * @throws {ValidationError} If listPath is invalid, doesn't exist, or contains no valid entries
 */
async function processList(listPath, outputOptions = {}) {
  const { quiet = false, verbose = false } = outputOptions;
  const entries = parseListFile(listPath);
  /** @type {BBoxFileResult[]} */
  const results = [];

  // WHY: Progress indicator is informational, suppress in quiet mode
  // WHY: Cast to ProgressIndicator since createProgress returns Object type
  const progress = quiet
    ? null
    : /** @type {ProgressIndicator} */ (createProgress(`Processing ${entries.length} entries`));

  // WHY: verbose mode shows entry count before processing
  if (verbose && !quiet) {
    printInfo(`Processing ${entries.length} entries from list file`);
  }

  for (let i = 0; i < entries.length; i++) {
    const entry = /** @type {ListEntry} */ (entries[i]);
    // WHY: entry could be undefined if index exceeds array bounds
    if (!entry) {
      continue;
    }

    if (progress) {
      progress.update(`${i + 1}/${entries.length} - ${path.basename(entry.path)}`);
    }

    try {
      // WHY: Validate input file exists before attempting bbox computation
      // List file might reference non-existent or moved files
      if (!fs.existsSync(entry.path)) {
        throw new ValidationError(`Input file not found: ${entry.path}`);
      }

      const result = await computeBBox(entry.path, entry.ids, entry.ignoreViewBox, false, {
        quiet,
        verbose
      });
      results.push(result);
    } catch (err) {
      // WHY: err is of type unknown in catch blocks, use type guard
      const message = err instanceof Error ? err.message : String(err);
      // WHY: Errors should always be printed, even in quiet mode
      printError(`Failed to process ${entry.path}: ${message}`);
      // WHY: results must be a Record<string, BBoxResult>, so wrap error in a special key
      results.push({
        filename: path.basename(entry.path),
        path: entry.path,
        results: { 'WHOLE CONTENT': { error: message } }
      });
    }
  }

  if (progress) {
    progress.done(`Processed ${entries.length} entries`);
  }
  return results;
}

// ============================================================================
// OUTPUT FORMATTING
// ============================================================================

/**
 * Format bbox for console output.
 *
 * @param {BBoxResult|null|undefined} bbox - BBox result object with x, y, width, height or error
 * @returns {string}
 */
function formatBBox(bbox) {
  if (!bbox) {
    return 'null';
  }
  if (bbox.error) {
    return `ERROR: ${bbox.error}`;
  }
  // WHY: x, y, width, height are optional in BBoxResult, use nullish coalescing
  const x = bbox.x ?? 0;
  const y = bbox.y ?? 0;
  const width = bbox.width ?? 0;
  const height = bbox.height ?? 0;
  return `{x: ${x.toFixed(2)}, y: ${y.toFixed(2)}, width: ${width.toFixed(2)}, height: ${height.toFixed(2)}}`;
}

/**
 * Print results to console.
 *
 * @param {BBoxFileResult[]} allResults - Array of file results with bboxes
 * @param {Object} [outputOptions] - Output options for quiet/verbose modes
 * @param {boolean} [outputOptions.quiet] - Minimal output mode
 * @param {boolean} [outputOptions.verbose] - Show detailed progress
 */
function printResults(allResults, outputOptions = {}) {
  const { quiet = false, verbose = false } = outputOptions;

  for (const item of allResults) {
    // WHY: In quiet mode, only output minimal bbox values without formatting
    if (quiet) {
      const keys = Object.keys(item.results);
      keys.forEach((key) => {
        const bbox = item.results[key];
        if (bbox && !bbox.error) {
          // WHY: Minimal output format for scripting: just the bbox values
          console.log(`${bbox.x ?? 0} ${bbox.y ?? 0} ${bbox.width ?? 0} ${bbox.height ?? 0}`);
        }
      });
    } else {
      console.log(`\nSVG: ${item.path}`);

      // WHY: verbose mode shows additional file info
      if (verbose) {
        console.log(`  File: ${item.filename}`);
        if (item.spriteInfo?.isSprite) {
          console.log(`  Type: Sprite sheet (${item.spriteInfo.stats?.count} sprites)`);
        }
      }

      const keys = Object.keys(item.results);
      keys.forEach((key, idx) => {
        const isLast = idx === keys.length - 1;
        const prefix = isLast ? '└─' : '├─';
        console.log(`${prefix} ${key}: ${formatBBox(item.results[key])}`);
      });
    }
  }
}

/**
 * Save results as JSON.
 *
 * DELEGATES TO: writeJSONOutput (lib/cli-utils.cjs)
 * WHY: Centralized JSON output handling ensures consistent behavior across all CLI tools
 * DO NOT: Implement custom JSON output logic here - use writeJSONOutput
 *
 * FEATURES (via writeJSONOutput):
 * - Supports `-` for stdout output (Unix convention)
 * - Validates output path (security)
 * - Handles EPIPE gracefully (broken pipe when piping to `head` etc.)
 * - Allows writing to cwd and tmpdir
 *
 * @param {BBoxFileResult[]} allResults - Array of file results with bboxes
 * @param {string} outputPath - Output JSON file path, or `-` for stdout
 */
function saveJSON(allResults, outputPath) {
  // Transform results array into path-keyed object
  // WHY: This format is more useful for programmatic consumption
  // Keys are file paths, values are bbox results
  /** @type {Record<string, Record<string, BBoxResult>>} */
  const json = {};
  for (const item of allResults) {
    json[item.path] = item.results;
  }

  // DELEGATE: Use shared writeJSONOutput for all JSON output handling
  // WHY: DRY principle - centralized logic for stdout, file validation, EPIPE handling
  // DO NOT: Add custom output logic here - all enhancements go in writeJSONOutput
  writeJSONOutput(json, outputPath);
}

// ============================================================================
// MAIN (with comprehensive error handling)
// ============================================================================

/**
 * Main entry point for the sbb-getbbox CLI tool.
 * Parses arguments, determines mode, and processes SVG files to extract bounding boxes.
 * @returns {Promise<void>}
 */
async function main() {
  // Parse arguments first to check quiet/verbose flags
  const args = argParser(process.argv);

  // WHY here, before any file is read (TRDD-HYW6HHP5): as a number flag
  // --fbf-frame went through parseFloat, so "7,23" pinned frame 7 and "2abc"
  // frame 2, and "0" passed (createArgParser never calls a flag's validator) and
  // was then dropped by `|| null`, so nothing was pinned, all without a word.
  // Now the flag is a string and any value but one positive integer is an error.
  const fbfFrame =
    args.flags['fbf-frame'] === undefined
      ? null
      : parseFrameNumberFlag(args.flags['fbf-frame'], '--fbf-frame');

  // WHY (TRDD-HYW6HHP5): --sprite and --fbf-frame act on one file only. --dir and
  // --list used to drop them without a word, so the user got bboxes they did not ask
  // for. Stop here, before any file is read or any browser starts, naming both flags.
  const batchFlag = args.flags.dir ? '--dir' : args.flags.list ? '--list' : null;
  const singleFlag = args.flags.sprite ? '--sprite' : fbfFrame !== null ? '--fbf-frame' : null;
  if (batchFlag && singleFlag) {
    throw new ValidationError(
      `${singleFlag} cannot be used with ${batchFlag}: ${singleFlag} works on a single file only`
    );
  }

  // WHY: Print banner before any processing, respecting quiet/json flags
  printBanner('sbb-getbbox', { quiet: args.flags.quiet, json: args.flags.json });

  // Determine mode based on flags and positional args
  let mode = null;
  if (args.flags.dir) {
    mode = 'dir';
  } else if (args.flags.list) {
    mode = 'list';
  } else if (args.positional.length > 0) {
    mode = 'file';
  } else {
    throw new ValidationError('No input specified. Use --help for usage information.');
  }

  // Determine JSON output path based on --json flag value
  // WHY: Support three modes:
  //   --json (no value) → auto-generate timestamped filename
  //   --json path.json → save to specified path
  //   --json - → output to stdout
  let jsonOutputPath = null;
  if (args.flags.json === true) {
    // Auto-generate filename: <input-basename>-bbox-<timestamp>.json
    // WHY: Provides predictable output filename without requiring user to specify
    const inputPath = args.flags.dir || args.flags.list || args.positional[0];
    if (inputPath) {
      const baseName = path.basename(inputPath, path.extname(inputPath));
      const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
      jsonOutputPath = `${baseName}-bbox-${timestamp}.json`;
    } else {
      jsonOutputPath = `bbox-results-${Date.now()}.json`;
    }
  } else if (typeof args.flags.json === 'string') {
    // Use specified path (including '-' for stdout)
    jsonOutputPath = args.flags.json;
  }

  /** @type {CLIOptions} */
  const options = {
    ignoreViewBox: args.flags['ignore-vbox'] || false,
    spriteMode: args.flags.sprite || false,
    jsonOutput: jsonOutputPath,
    quiet: args.flags.quiet || false,
    verbose: args.flags.verbose || false
  };

  /** @type {BBoxFileResult[]} */
  let allResults = [];

  // Process based on mode
  if (mode === 'file') {
    const svgPath = args.positional[0];
    // WHY: Type guard - we know svgPath exists since mode === 'file' implies positional.length > 0
    if (!svgPath) {
      throw new ValidationError('No SVG file specified');
    }
    const objectIds = args.positional.slice(1);

    // WHY: Pass quiet/verbose options to control output during computation
    const result = await computeBBox(
      svgPath,
      objectIds,
      options.ignoreViewBox,
      options.spriteMode,
      {
        quiet: options.quiet,
        verbose: options.verbose,
        fbfFrame
      }
    );
    allResults.push(result);
  } else if (mode === 'dir') {
    const filter = args.flags.filter || null;
    // WHY: Pass quiet/verbose options to directory processing
    allResults = await processDirectory(args.flags.dir, filter, options.ignoreViewBox, {
      quiet: options.quiet,
      verbose: options.verbose
    });
  } else if (mode === 'list') {
    // WHY: Pass quiet/verbose options to list processing
    allResults = await processList(args.flags.list, {
      quiet: options.quiet,
      verbose: options.verbose
    });
  }

  // Output results
  if (options.jsonOutput) {
    saveJSON(allResults, options.jsonOutput);
  } else {
    // WHY: Pass quiet/verbose options to control output formatting
    printResults(allResults, {
      quiet: options.quiet,
      verbose: options.verbose
    });
  }
}

// ============================================================================
// ENTRY POINT
// ============================================================================

if (require.main === module) {
  runCLI(main);
}

// WHY export `main` (the inner async function, NOT runCLI(main)): the
// in-process test helper (tests/helpers/in-process-cli.js) already does its
// own exit-code capture and error handling. Wrapping with runCLI would
// double-handle: parseArgs's process.exit(0) for --help would be caught by
// runCLI as an "unexpected error" and re-thrown with exit code 1, breaking
// tests. Tests get the raw main(); production gets runCLI(main) via the
// require.main guard above.
module.exports = {
  main,
  computeBBox,
  processDirectory,
  processList,
  repairSvgAttributes
};
