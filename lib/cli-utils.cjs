/**
 * CLI Utilities
 *
 * Shared utilities for all SVG-BBOX command-line tools.
 * Provides consistent argument parsing, error handling, and output formatting.
 *
 * @module cli-utils
 */

/**
 * @typedef {Object} OptionDef
 * @property {string} name - Flag name (e.g., 'json' for --json)
 * @property {string} [alias] - Short alias (e.g., 'j' for -j)
 * @property {'boolean'|'string'|'number'|'optional-string'} type - Flag type
 * For 'optional-string': returns true if flag present with no value, string if value given
 * @property {string} [description] - Flag description for help text
 * @property {string} [valueLabel] - Override for the help-text value placeholder
 *   (e.g. '<1-255>' instead of the default '<value>'). Display-only — does NOT
 *   change parsing behavior.
 * @property {boolean} [advanced] - Group this flag under "Advanced options" in help.
 *   Use for power-user knobs whose defaults are usually fine.
 * @property {*} [default] - Default value if flag not specified
 * @property {function(*): boolean} [validator] - Custom validation function
 * @property {string} [validationError] - Error message when validation fails
 */

/**
 * @typedef {Object} PositionalDef
 * @property {string} name - Positional argument name
 * @property {boolean} [required] - Whether the argument is required
 * @property {string} [description] - Argument description for help text
 */

/**
 * @typedef {Object} ModeConfig
 * @property {string} description - Mode description for help text
 * @property {OptionDef[]} [flags] - Mode-specific flags
 * @property {PositionalDef[]} [positional] - Positional argument definitions
 */

/**
 * @typedef {string|{mode: string, consumesValue?: boolean, valueTarget?: string}} ModeFlagConfig
 * Mode flag trigger configuration - either simple string mode name or object with options
 */

/**
 * @typedef {Object} FlagMaps
 * @property {Map<string, OptionDef>} byName - Flags indexed by --name
 * @property {Map<string, OptionDef>} byAlias - Flags indexed by -alias
 */

/**
 * @typedef {Object} ModeDetectionResult
 * @property {string} mode - Detected mode name
 * @property {string[]} flagsConsumed - Flags to remove from args
 * @property {Object<string, string>} additionalFlags - Flag values to add to result
 */

/**
 * @typedef {Object} ParseResult
 * @property {Object<string, *>} flags - Parsed flag values
 * @property {string[]} positional - Positional arguments
 */

/**
 * @typedef {Object} ModeParseResult
 * @property {string} mode - Detected mode name
 * @property {Object<string, *>} flags - Parsed flag values
 * @property {string[]} positional - Positional arguments
 */

const { SVGBBoxError, EXIT_CODES } = require('./security-utils.cjs');
const helpFormatter = require('./help-formatter.cjs');
const { consumeBackendFlags } = require('./browser-backend.cjs');

// ============================================================================
// ERROR HANDLING
// ============================================================================

/**
 * Sets up global error handlers for unhandled promise rejections, uncaught exceptions,
 * and broken pipe signals (EPIPE).
 *
 * EPIPE HANDLING:
 * When piping output to tools like `head`, `grep`, or any process that closes
 * its stdin early, Node.js receives EPIPE. Without a handler, this causes
 * an uncaught exception. With proper handling, we exit silently (exit code 0)
 * as this is expected behavior, not an error.
 *
 * WHY: Enables clean piping: `sbb-getbbox file.svg --json - | head -1`
 * DO NOT: Print error messages for EPIPE - it pollutes output and confuses users
 *
 * Ensures clean process exit with proper error messages for actual errors.
 */
function setupErrorHandlers() {
  // EPIPE HANDLER: Handle broken pipe gracefully
  // WHY: When piping to tools that close early (head, grep -m1), EPIPE is expected
  // We should exit silently with success, not throw an error
  // DO NOT: Remove this handler - it would break piping to other tools
  process.stdout.on('error', (err) => {
    // Type guard: NodeJS errors have 'code' property for system errors
    const nodeErr = /** @type {NodeJS.ErrnoException} */ (err);
    if (nodeErr.code === 'EPIPE') {
      // Silent exit - EPIPE is not an error when piping
      // Exit code 0 because the tool did its job successfully
      process.exit(0);
    }
    // Re-throw other errors
    throw err;
  });

  // Also handle stderr EPIPE (rare but possible)
  process.stderr.on('error', (err) => {
    // Type guard: NodeJS errors have 'code' property for system errors
    const nodeErr = /** @type {NodeJS.ErrnoException} */ (err);
    if (nodeErr.code === 'EPIPE') {
      process.exit(0);
    }
    throw err;
  });

  process.on('unhandledRejection', (reason, _promise) => {
    console.error('Unhandled Promise Rejection:');
    console.error(reason);
    // Type guard to check if reason is an Error object with a stack property
    if (reason && typeof reason === 'object' && 'stack' in reason) {
      console.error(reason.stack);
    }
    process.exit(1);
  });

  process.on('uncaughtException', (error) => {
    // EPIPE in uncaughtException should also be handled gracefully
    // WHY: Some EPIPE errors may bubble up as uncaughtException
    // @ts-ignore - Node.js errors have code property but base Error type doesn't define it
    if (error && /** @type {NodeJS.ErrnoException} */ (error).code === 'EPIPE') {
      process.exit(0);
    }

    console.error('Uncaught Exception:');
    console.error(error);
    if (error.stack) {
      console.error(error.stack);
    }
    process.exit(1);
  });
}

/**
 * Wraps an async main function with proper error handling.
 *
 * @param {Function} mainFn - Async function to execute
 * @returns {Promise<void>}
 *
 * @example
 * runCLI(async () => {
 *   const args = parseArgs(process.argv);
 *   await processFile(args.input);
 * });
 */
async function runCLI(mainFn) {
  setupErrorHandlers();

  try {
    await mainFn();
  } catch (err) {
    // Type guard: ensure err is an Error object for proper property access
    const error = err instanceof Error ? err : new Error(String(err));

    if (error instanceof SVGBBoxError) {
      // Custom error - show user-friendly message with proper formatting
      printError(error.message);
      if (error.details && Object.keys(error.details).length > 0) {
        console.error('Details:', error.details);
      }
    } else {
      // Unexpected error - show full details
      printError('Unexpected error');
      console.error(error.message || error);
      if (error.stack) {
        console.error(error.stack);
      }
    }

    // Show guidance hint if available
    const guidance = getGuidance(error);
    if (guidance) {
      printHint(guidance);
    }

    // Use appropriate exit code based on error type
    const exitCode = getExitCode(error);
    process.exit(exitCode);
  }
}

// ============================================================================
// ARGUMENT PARSING
// ============================================================================

/**
 * A negative number such as -5, -2.5, -.5 or -1e3 (a value, not a flag).
 * @type {RegExp}
 */
const NEGATIVE_NUMBER_RE = /^-(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/;

/**
 * Tells whether a token cannot be the value of a value-taking flag.
 *
 * WHY (TRDD-PWF4BUK9): a value flag used to take the next token unchecked, so
 * `--out-diff --headless` made "--headless" the output path and the headless
 * flag was lost. A token that starts with "-" is a flag, except a lone "-"
 * (stdin/stdout by Unix convention) and a negative number (e.g. --margin -5).
 * A value that really starts with "-" can be given as --flag=value (createModeArgParser).
 *
 * @param {string|undefined} token - The token after a value-taking flag
 * @returns {boolean} True when the token is missing or is itself a flag
 */
function isMissingFlagValue(token) {
  if (token === undefined) return true;
  if (!token.startsWith('-') || token === '-') return false;
  return !NEGATIVE_NUMBER_RE.test(token);
}

/**
 * Parses the value of a flag that takes ONE FBF frame number (1-based).
 *
 * WHY (TRDD-HYW6HHP5): these flags were declared as numbers, and numbers are
 * parsed with parseFloat, so "7,23" pinned frame 7, "1-30" frame 1 and "2abc"
 * frame 2 without a word. Only sbb-svg2png takes lists and ranges; every other
 * tool needs exactly one positive base-10 integer, so anything else is an error
 * that names the flag and the value.
 *
 * @param {unknown} raw - The value as given on the command line
 * @param {string} [flagName='--fbf-frame'] - Flag name for the error message
 * @returns {number} The frame number (>= 1)
 * @throws {Error} When the value is not one positive integer
 */
function parseFrameNumberFlag(raw, flagName = '--fbf-frame') {
  const text = String(raw ?? '').trim();
  const value = /^[0-9]+$/.test(text) ? Number(text) : NaN;
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new Error(
      `${flagName} expects one positive integer (1-based frame number), got "${String(raw)}"`
    );
  }
  return value;
}

/**
 * Creates a command-line argument parser with consistent behavior.
 *
 * @param {Object} config - Parser configuration
 * @param {string} config.name - Command name
 * @param {string} config.description - Command description (one-line tagline)
 * @param {string|string[]} config.usage - Usage string or array of usage lines
 * @param {OptionDef[]} config.flags - Flag definitions
 * @param {number} [config.minPositional=0] - Minimum positional arguments
 * @param {number} [config.maxPositional=Infinity] - Maximum positional arguments
 * @param {string} [config.tagline] - Short tagline shown in the help-screen header box
 *   (defaults to `description` if omitted).
 * @param {string} [config.longDescription] - Multi-paragraph DESCRIPTION block
 *   shown beneath the header box.
 * @param {Array<{title: string, command: string|string[]}>} [config.examples]
 *   Worked examples shown in the EXAMPLES section.
 * @param {{flag: string, argLabel: string, formatBody: string, examples?: string[]}} [config.batch]
 *   Batch-mode documentation (rendered as the BATCH MODE section).
 * @param {{flags: Array<{flag: string, description: string}>}} [config.fbf]
 *   FBF.SVG flag documentation (rendered as the FBF.SVG SUPPORT section).
 * @param {{inkscape?: boolean, extra?: Array<[string, string]>}} [config.environment]
 *   Override or extend the ENVIRONMENT section.
 * @param {Array<[number, string]>} [config.exitCodes] - Exit-code reference table.
 * @param {string} [config.notes] - Free-form NOTES section.
 * @returns {function(string[]): ParseResult} Parser function
 *
 * @example
 * const parser = createArgParser({
 *   name: 'svg-tool',
 *   description: 'Process SVG files',
 *   usage: 'svg-tool [options] <input.svg> [output.svg]',
 *   flags: [
 *     { name: 'json', alias: 'j', description: 'Output as JSON', type: 'boolean' },
 *     { name: 'output', alias: 'o', description: 'Output file', type: 'string' }
 *   ],
 *   minPositional: 1,
 *   maxPositional: 2
 * });
 *
 * const args = parser(process.argv);
 * // { flags: { json: true, output: 'out.json' }, positional: ['input.svg'] }
 */
function createArgParser(config) {
  const {
    name,
    description,
    usage,
    flags = /** @type {OptionDef[]} */ ([]),
    minPositional = 0,
    maxPositional = Infinity
  } = config;

  // Build flag lookup maps
  /** @type {Map<string, OptionDef>} */
  const flagsByName = new Map();
  /** @type {Map<string, OptionDef>} */
  const flagsByAlias = new Map();

  for (const flag of flags) {
    flagsByName.set(`--${flag.name}`, flag);
    if (flag.alias) {
      flagsByAlias.set(`-${flag.alias}`, flag);
    }
  }

  /**
   * Prints help message and exits. Delegates to the unified help formatter
   * so every CLI tool has the same branded layout.
   */
  function printHelp() {
    const usageLines = Array.isArray(usage) ? usage : [usage];
    /** @type {*} */
    const cfg = config;
    console.log(
      helpFormatter.renderHelp({
        toolName: name,
        tagline: cfg.tagline || description,
        description: cfg.longDescription || undefined,
        usage: usageLines,
        examples: cfg.examples,
        commonOptions: helpFormatter.DEFAULT_COMMON_OPTIONS,
        options: flags,
        batch: cfg.batch,
        fbf: cfg.fbf,
        environment: cfg.environment,
        exitCodes: cfg.exitCodes,
        notes: cfg.notes
      })
    );
  }

  /**
   * Prints version information and exits.
   */
  function printVersion() {
    // Try to read version from package.json
    try {
      const pkg = require('../package.json');
      console.log(`${name} version ${pkg.version}`);
    } catch {
      console.log(`${name} (version unknown)`);
    }
  }

  /**
   * Parses command-line arguments.
   *
   * @param {string[]} argv - Process argv array
   * @returns {ParseResult} Parsed arguments
   */
  function parse(argv) {
    // Skip node and script name
    const args = consumeBackendFlags(argv.slice(2));

    /** @type {ParseResult} */
    const result = {
      flags: /** @type {Object<string, *>} */ ({}),
      positional: /** @type {string[]} */ ([])
    };

    for (let i = 0; i < args.length; i++) {
      const arg = /** @type {string} */ (args[i]);

      // Handle help
      if (arg === '--help' || arg === '-h') {
        printHelp();
        process.exit(0);
      }

      // Handle version
      if (arg === '--version' || arg === '-v') {
        printVersion();
        process.exit(0);
      }

      // Handle flags
      const flag = flagsByName.get(arg) || flagsByAlias.get(arg);

      if (flag) {
        if (flag.type === 'boolean') {
          result.flags[flag.name] = true;
        } else if (flag.type === 'string') {
          // Next argument is the value; it must not be another flag (TRDD-PWF4BUK9)
          if (isMissingFlagValue(args[i + 1])) {
            throw new Error(`Missing value for flag: ${arg}`);
          }
          i++;
          result.flags[flag.name] = /** @type {string} */ (args[i]);
        } else if (flag.type === 'number') {
          // NUMBER TYPE: Parse next argument as a number
          // WHY: OptionDef typedef supports 'number' type for numeric flags like --margin, --timeout
          // Consistent with createModeArgParser's parseFlagValue() number handling (lines 495-499)
          // WHY isMissingFlagValue: the next token must not be another flag (TRDD-PWF4BUK9)
          if (isMissingFlagValue(args[i + 1])) {
            throw new Error(`Missing value for flag: ${arg}`);
          }
          i++;
          const numValue = parseFloat(/** @type {string} */ (args[i]));
          // VALIDATION: Reject NaN values with clear error message
          // WHY: Silent NaN propagation causes confusing downstream errors
          if (isNaN(numValue)) {
            throw new Error(`Invalid number for --${flag.name}: "${args[i]}"`);
          }
          result.flags[flag.name] = numValue;
        } else if (flag.type === 'optional-string') {
          // OPTIONAL-STRING TYPE: Value is optional
          // WHY: Supports flags like --json that can be used as:
          //   --json (no value) → returns true (auto-generate filename)
          //   --json output.json → returns "output.json" (specified path)
          //   --json - → returns "-" (stdout)
          const nextArg = args[i + 1];
          // Check if next arg is a value (not a flag)
          // WHY: `-` alone means stdout (Unix convention), but `--flag` or `-x` are flags
          const isValue = nextArg !== undefined && (nextArg === '-' || !nextArg.startsWith('-'));
          if (isValue) {
            // Next arg is a value, use it
            i++;
            result.flags[flag.name] = /** @type {string} */ (nextArg);
          } else {
            // No value provided, set to true to indicate flag was present
            result.flags[flag.name] = true;
          }
        }
      } else if (arg.startsWith('-')) {
        // Unknown flag
        throw new Error(`Unknown flag: ${arg}\nUse --help for usage information.`);
      } else {
        // Positional argument
        result.positional.push(arg);
      }
    }

    // Validate positional argument count
    if (result.positional.length < minPositional) {
      throw new Error(
        `Too few arguments (got ${result.positional.length}, need at least ${minPositional})\n` +
          'Use --help for usage information.'
      );
    }

    if (result.positional.length > maxPositional) {
      throw new Error(
        `Too many arguments (got ${result.positional.length}, maximum ${maxPositional})\n` +
          'Use --help for usage information.'
      );
    }

    return result;
  }

  return parse;
}

/**
 * Creates a mode-aware CLI argument parser with advanced features.
 *
 * Supports:
 * - Multiple command modes (e.g., 'list', 'extract', 'rename')
 * - Mode-specific flags and positional arguments
 * - Global flags available in all modes
 * - Flag-based mode triggers (e.g., --list, --extract ID)
 * - Type validation (boolean, string, number)
 * - Default values for flags
 * - Custom validators for flag values
 * - Parameterized flags with --flag value or --flag=value syntax
 * - Mode-specific help (tool --help vs tool mode --help)
 *
 * @param {Object} config - Parser configuration
 * @param {string} config.name - Command name
 * @param {string} config.description - Command description (one-line tagline)
 * @param {Object<string, ModeConfig>} [config.modes] - Mode definitions (optional)
 * @param {OptionDef[]} [config.globalFlags] - Flags available in all modes
 * @param {string|null} [config.defaultMode] - Default mode if none specified
 * @param {Object<string, ModeFlagConfig>} [config.modeFlags] - Flag-based mode triggers (optional)
 * @param {string} [config.tagline] - Header-box tagline (defaults to `description`).
 * @param {string} [config.longDescription] - DESCRIPTION block beneath the header.
 * @param {Array<{title: string, command: string|string[]}>} [config.examples] - EXAMPLES section.
 * @param {string} [config.modeFlagsHelp] - Free-form text appended after the modes table.
 * @param {{flag: string, argLabel: string, formatBody: string, examples?: string[]}} [config.batch]
 * @param {{flags: Array<{flag: string, description: string}>}} [config.fbf]
 * @param {{inkscape?: boolean, extra?: Array<[string, string]>}} [config.environment]
 * @param {Array<[number, string]>} [config.exitCodes]
 * @param {string} [config.notes]
 * @returns {function(string[]): ModeParseResult} Parser function
 *
 * @example
 * // Traditional subcommand-based modes
 * const parser = createModeArgParser({
 *   name: 'sbb-extract',
 *   description: 'Extract and rename SVG objects',
 *   defaultMode: 'list',
 *   globalFlags: [
 *     { name: 'json', alias: 'j', type: 'boolean', description: 'Output as JSON' },
 *     { name: 'verbose', alias: 'v', type: 'boolean', description: 'Verbose output' }
 *   ],
 *   modes: {
 *     'list': {
 *       description: 'List all extractable objects in SVG',
 *       positional: [
 *         { name: 'input', required: true, description: 'Input SVG file' }
 *       ]
 *     },
 *     'extract': {
 *       description: 'Extract a single object by ID',
 *       flags: [
 *         {
 *           name: 'margin',
 *           alias: 'm',
 *           type: 'number',
 *           default: 0,
 *           description: 'Margin in pixels',
 *           validator: (v) => v >= 0
 *         }
 *       ],
 *       positional: [
 *         { name: 'input', required: true, description: 'Input SVG file' },
 *         { name: 'id', required: true, description: 'Object ID to extract' },
 *         { name: 'output', required: true, description: 'Output SVG file' }
 *       ]
 *     }
 *   }
 * });
 *
 * const args = parser(process.argv);
 * // Returns: { mode: 'list', flags: { json: true, ... }, positional: ['input.svg'] }
 *
 * @example
 * // Flag-based mode triggers
 * const parser = createModeArgParser({
 *   name: 'sbb-extract',
 *   description: 'Extract and rename SVG objects',
 *   modes: { ... },
 *   modeFlags: {
 *     '--list': 'list',  // Simple mapping
 *     '--extract': {
 *       mode: 'extract',
 *       consumesValue: true,
 *       valueTarget: 'extractId'  // Stores next arg as flags.extractId
 *     },
 *     '--export-all': {
 *       mode: 'exportAll',
 *       consumesValue: true,
 *       valueTarget: 'outDir'
 *     }
 *   }
 * });
 *
 * // Usage: tool input.svg --extract myId --margin 10
 * // Returns: { mode: 'extract', flags: { extractId: 'myId', margin: 10 }, positional: ['input.svg'] }
 */
function createModeArgParser(config) {
  const {
    name,
    description,
    modes = /** @type {Object<string, ModeConfig>} */ ({}),
    globalFlags = /** @type {OptionDef[]} */ ([]),
    defaultMode = /** @type {string|null} */ (null),
    modeFlags = /** @type {Object<string, ModeFlagConfig>} */ ({})
  } = config;

  const { getVersion } = require('../version.cjs');

  /**
   * Builds flag lookup maps for a given flag list.
   *
   * @param {OptionDef[]} flags - Flag definitions
   * @returns {FlagMaps} Maps for name and alias lookups
   */
  function buildFlagMaps(flags) {
    /** @type {Map<string, OptionDef>} */
    const byName = new Map();
    /** @type {Map<string, OptionDef>} */
    const byAlias = new Map();

    for (const flag of flags) {
      byName.set(`--${flag.name}`, flag);
      if (flag.alias) {
        byAlias.set(`-${flag.alias}`, flag);
      }
    }

    return { byName, byAlias };
  }

  /**
   * Parses a flag value according to its type definition.
   *
   * @param {OptionDef} flag - Flag definition
   * @param {string} value - Raw string value
   * @returns {string|number|boolean} Parsed value
   * @throws {Error} If validation fails
   */
  function parseFlagValue(flag, value) {
    /** @type {string | number | boolean} */
    let parsed;

    // Type conversion
    if (flag.type === 'number') {
      parsed = parseFloat(value);
      if (isNaN(parsed)) {
        throw new Error(`Invalid number for --${flag.name}: "${value}"`);
      }
    } else if (flag.type === 'boolean') {
      // Boolean flags are handled differently (no value needed)
      parsed = true;
    } else {
      // string type needs no conversion
      parsed = value;
    }

    // Custom validation
    if (flag.validator && !flag.validator(parsed)) {
      throw new Error(
        `Validation failed for --${flag.name}: "${value}"\n` +
          (flag.validationError || 'Value does not meet requirements')
      );
    }

    return parsed;
  }

  /**
   * Detects mode from flag-based mode triggers.
   * Scans arguments for flags that trigger specific modes and extracts their values.
   *
   * @param {string[]} args - Arguments to scan
   * @returns {ModeDetectionResult|null} Mode detection result or null if no mode flag found
   */
  function detectModeFromFlags(args) {
    for (let i = 0; i < args.length; i++) {
      const arg = /** @type {string} */ (args[i]);

      // Skip non-flag arguments
      if (!arg.startsWith('-')) {
        continue;
      }

      // Check if this flag is a mode trigger
      const modeFlagConfig = modeFlags[arg];
      if (!modeFlagConfig) {
        continue;
      }

      // Found a mode trigger flag
      /** @type {string[]} */
      const flagsConsumed = [arg];
      /** @type {Object<string, string>} */
      const additionalFlags = {};
      /** @type {string} */
      let mode;

      // Handle two config formats:
      // 1. Simple string: '--list': 'list'
      // 2. Object with options: '--extract': { mode: 'extract', consumesValue: true, valueTarget: 'extractId' }
      if (typeof modeFlagConfig === 'string') {
        mode = modeFlagConfig;
      } else {
        mode = modeFlagConfig.mode;

        // If this mode flag consumes a value, capture it
        // EXCEPTION: If next arg is --help or -h, don't consume it (allow mode-specific help)
        if (modeFlagConfig.consumesValue) {
          if (i + 1 >= args.length) {
            throw new Error(`Missing value for mode flag: ${arg}`);
          }

          const nextArg = /** @type {string} */ (args[i + 1]);

          // Check if user is requesting mode-specific help (e.g., --extract --help)
          // Don't consume --help/-h as a value, let it be processed for mode help
          if (nextArg === '--help' || nextArg === '-h') {
            // Don't consume --help, just return the mode
            // The main parser will detect --help in modeArgs and show mode help
            return {
              mode,
              flagsConsumed,
              additionalFlags
            };
          }

          // WHY (TRDD-PWF4BUK9): another flag is not a value; taking it would
          // silently drop that flag (e.g. --batch --headless).
          if (isMissingFlagValue(nextArg)) {
            throw new Error(`Missing value for mode flag: ${arg}`);
          }

          flagsConsumed.push(nextArg);

          // Store the value in the specified target
          if (modeFlagConfig.valueTarget) {
            additionalFlags[modeFlagConfig.valueTarget] = nextArg;
          }
        }
      }

      return {
        mode,
        flagsConsumed,
        additionalFlags
      };
    }

    return null;
  }

  /**
   * Prints general help showing all available modes and global options.
   * Called when user runs the command without arguments or with --help.
   * @returns {void}
   */
  function printGeneralHelp() {
    /** @type {*} */
    const cfg = config;

    // Build modes dict with trigger-flag annotation appended to each
    // description so multi-mode tools still show their --batch / --extract
    // trigger flags inline.
    /** @type {Object<string, {description: string}>} */
    const modesForFormatter = {};
    for (const modeName of Object.keys(modes).sort()) {
      const modeConfig = modes[modeName];
      if (!modeConfig) continue;
      const isDefault = modeName === defaultMode ? ' (default)' : '';
      let flagTrigger = '';
      if (Object.keys(modeFlags).length > 0) {
        const triggerFlags = Object.entries(modeFlags)
          .filter(([, mc]) => {
            const configMode = typeof mc === 'string' ? mc : mc.mode;
            return configMode === modeName;
          })
          .map(([flag]) => flag);
        if (triggerFlags.length > 0) {
          flagTrigger = ` [trigger: ${triggerFlags.join(', ')}]`;
        }
      }
      modesForFormatter[modeName] = {
        description: `${modeConfig.description}${isDefault}${flagTrigger}`
      };
    }

    /** @type {string[]} */
    const usageLines =
      Object.keys(modeFlags).length > 0
        ? [`${name} [options] <arguments>`, `${name} --<mode-flag> [options] [arguments]`]
        : [
            `${name} <mode> [options] [arguments]`,
            `${name} <mode> --help   (for mode-specific help)`
          ];

    console.log(
      helpFormatter.renderHelp({
        toolName: name,
        tagline: cfg.tagline || description,
        description: cfg.longDescription || undefined,
        usage: usageLines,
        examples: cfg.examples,
        modes: Object.keys(modesForFormatter).length > 0 ? modesForFormatter : undefined,
        modeFlagsHelp: cfg.modeFlagsHelp,
        commonOptions: helpFormatter.DEFAULT_COMMON_OPTIONS,
        options: globalFlags,
        batch: cfg.batch,
        fbf: cfg.fbf,
        environment: cfg.environment,
        exitCodes: cfg.exitCodes,
        notes: cfg.notes
      })
    );
  }

  /**
   * Prints mode-specific help.
   *
   * @param {string} modeName - Mode name
   */
  function printModeHelp(modeName) {
    const mode = modes[modeName];
    if (!mode) {
      throw new Error(`Unknown mode: ${modeName}\nUse --help to see available modes.`);
    }
    /** @type {*} */
    const cfg = config;

    // Build usage string
    let usageStr = `${name} ${modeName}`;
    const modeSpecificFlags = mode.flags || [];
    const allFlags = [...globalFlags, ...modeSpecificFlags];
    if (allFlags.length > 0) usageStr += ' [options]';
    if (mode.positional && mode.positional.length > 0) {
      for (const pos of mode.positional) {
        usageStr += pos.required ? ` <${pos.name}>` : ` [${pos.name}]`;
      }
    }

    // Format positional args as a NOTE section after the table-formatted layout.
    let positionalNote = '';
    if (mode.positional && mode.positional.length > 0) {
      const lines = [];
      const maxPosLen = Math.max(
        ...mode.positional.map((/** @type {PositionalDef} */ p) => p.name.length)
      );
      for (const pos of mode.positional) {
        const padding = ' '.repeat(maxPosLen - pos.name.length + 2);
        const requiredStr = pos.required ? '(required)' : '(optional)';
        const desc = pos.description || '';
        lines.push(`  ${pos.name}${padding}${desc} ${requiredStr}`);
      }
      positionalNote = `Positional arguments:\n${lines.join('\n')}`;
    }

    console.log(
      helpFormatter.renderHelp({
        toolName: `${name} ${modeName}`,
        tagline: mode.description,
        description: positionalNote || undefined,
        usage: [usageStr],
        commonOptions: helpFormatter.DEFAULT_COMMON_OPTIONS,
        options: [...modeSpecificFlags, ...globalFlags],
        environment: cfg.environment,
        exitCodes: cfg.exitCodes
      })
    );
  }

  /**
   * Prints version information for the CLI tool.
   * Uses getVersion() from version.cjs for consistency.
   * @returns {void}
   */
  function printVersion() {
    const version = getVersion();
    console.log(`${name} version ${version}`);
  }

  /**
   * Parses command-line arguments with mode awareness.
   *
   * @param {string[]} argv - Process argv array
   * @returns {ModeParseResult} Parsed arguments with mode, flags, and positional
   */
  function parse(argv) {
    // Skip node and script name
    const args = consumeBackendFlags(argv.slice(2));

    // Check for global help/version first
    if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
      printGeneralHelp();
      process.exit(0);
    }

    if (args[0] === '--version' || args[0] === '-v') {
      printVersion();
      process.exit(0);
    }

    // Detect mode
    /** @type {string|null} */
    let mode = defaultMode;
    let modeIndex = -1;
    let modeArgs = args;
    /** @type {Object<string, string>} */
    const modeFlagValues = {};

    // Check for flag-based mode triggers first (if configured)
    if (Object.keys(modeFlags).length > 0) {
      const modeFromFlag = detectModeFromFlags(args);
      if (modeFromFlag) {
        mode = modeFromFlag.mode;

        // Remove consumed flags from args
        const argsToProcess = args.filter((arg) => !modeFromFlag.flagsConsumed.includes(arg));
        modeArgs = argsToProcess;

        // Store any captured values
        Object.assign(modeFlagValues, modeFromFlag.additionalFlags);
      }
    }

    // If no mode from flags, check if first argument is a mode name (traditional approach)
    const firstArg = args[0];
    if (!mode && firstArg !== undefined && Object.prototype.hasOwnProperty.call(modes, firstArg)) {
      mode = firstArg;
      modeIndex = 0;
      modeArgs = args.slice(modeIndex + 1);
    }

    // No mode detected and no default mode
    if (!mode) {
      throw new Error(
        `No mode specified and no default mode configured.\n` + `Use --help to see available modes.`
      );
    }

    const modeConfig = modes[mode];
    if (!modeConfig) {
      throw new Error(`Invalid mode: ${mode}\nUse --help to see available modes.`);
    }

    // Check for mode-specific help
    if (modeArgs.length > 0 && (modeArgs[0] === '--help' || modeArgs[0] === '-h')) {
      printModeHelp(mode);
      process.exit(0);
    }

    // Build combined flag maps (global + mode-specific)
    const modeSpecificFlags = modeConfig.flags || /** @type {OptionDef[]} */ ([]);
    /** @type {OptionDef[]} */
    const allFlags = [...globalFlags, ...modeSpecificFlags];
    const { byName, byAlias } = buildFlagMaps(allFlags);

    /** @type {ModeParseResult} */
    const result = {
      mode,
      flags: /** @type {Object<string, *>} */ ({}),
      positional: /** @type {string[]} */ ([])
    };

    // Apply default values for flags
    for (const flag of allFlags) {
      if (flag.default !== undefined) {
        result.flags[flag.name] = flag.default;
      }
    }

    // Add values captured from mode flags
    Object.assign(result.flags, modeFlagValues);

    // Parse arguments
    for (let i = 0; i < modeArgs.length; i++) {
      const arg = /** @type {string} */ (modeArgs[i]);

      // Handle --flag=value syntax
      if (arg.startsWith('--') && arg.includes('=')) {
        const [flagName, ...valueParts] = arg.split('=');
        const value = valueParts.join('='); // Handle values with = in them

        const flag = byName.get(/** @type {string} */ (flagName));
        if (!flag) {
          throw new Error(`Unknown flag: ${flagName}\nUse --help for usage information.`);
        }

        if (flag.type === 'boolean') {
          throw new Error(
            `Boolean flag ${flagName} does not accept a value.\n` +
              `Use ${flagName} without '=value'.`
          );
        }

        result.flags[flag.name] = parseFlagValue(flag, value);
        continue;
      }

      // Handle regular flags
      const flag = byName.get(arg) || byAlias.get(arg);

      if (flag) {
        if (flag.type === 'boolean') {
          result.flags[flag.name] = true;
        } else if (flag.type === 'optional-string') {
          // OPTIONAL-STRING TYPE: Value is optional
          // WHY: Supports flags like --json that can be used as:
          //   --json (no value) → returns true (auto-generate filename)
          //   --json output.json → returns "output.json" (specified path)
          //   --json - → returns "-" (stdout)
          const nextArg = modeArgs[i + 1];
          // Check if next arg is a value (not a flag)
          // WHY: `-` alone means stdout (Unix convention), but `--flag` or `-x` are flags
          const isValue = nextArg !== undefined && (nextArg === '-' || !nextArg.startsWith('-'));
          if (isValue) {
            // Next arg is a value, use it
            i++;
            result.flags[flag.name] = /** @type {string} */ (nextArg);
          } else {
            // No value provided, set to true to indicate flag was present
            result.flags[flag.name] = true;
          }
        } else {
          // Next argument is the value; it must not be another flag (TRDD-PWF4BUK9:
          // `--out-diff --headless` used to take --headless as the diff path)
          if (isMissingFlagValue(modeArgs[i + 1])) {
            throw new Error(`Missing value for flag: ${arg}`);
          }
          i++;
          result.flags[flag.name] = parseFlagValue(flag, /** @type {string} */ (modeArgs[i]));
        }
      } else if (arg.startsWith('-')) {
        // Unknown flag
        throw new Error(`Unknown flag: ${arg}\nUse --help for usage information.`);
      } else {
        // Positional argument
        result.positional.push(arg);
      }
    }

    // Validate positional arguments
    const positionalConfig = modeConfig.positional || /** @type {PositionalDef[]} */ ([]);
    const requiredPositional = positionalConfig.filter(
      (/** @type {PositionalDef} */ p) => p.required
    );

    if (result.positional.length < requiredPositional.length) {
      const missing = requiredPositional[result.positional.length];
      // Defensive check: missing should always be defined due to the length check above
      const missingName = missing ? missing.name : 'argument';
      throw new Error(
        `Missing required argument: <${missingName}>\n` +
          `Use ${name} ${mode} --help for usage information.`
      );
    }

    if (result.positional.length > positionalConfig.length) {
      throw new Error(
        `Too many arguments (got ${result.positional.length}, ` +
          `maximum ${positionalConfig.length})\n` +
          `Use ${name} ${mode} --help for usage information.`
      );
    }

    return result;
  }

  return parse;
}

// ============================================================================
// OUTPUT FORMATTING
// ============================================================================

const fs = require('fs');
const path = require('path');

/**
 * Path to the ASCII art banner file
 * WHY: Centralized banner location for all CLI tools
 */
const BANNER_PATH = path.join(__dirname, '..', 'assets', 'svg-bbox_logo_txt.txt');

/**
 * Cached banner content to avoid repeated file reads
 * @type {string|null}
 */
let cachedBanner = null;

/**
 * Gets the package version from package.json
 * WHY: Display version alongside banner for user context
 * @returns {string} Package version
 */
function getPackageVersion() {
  try {
    const pkgPath = path.join(__dirname, '..', 'package.json');
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return pkg.version || 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Prints the SVG-BBOX ASCII art banner with tool name and version.
 *
 * WHY THIS FUNCTION EXISTS:
 * All CLI tools should display a consistent branded banner at startup.
 * This provides visual identity and shows version for troubleshooting.
 *
 * BEHAVIOR:
 * - Prints banner to stderr (so stdout remains clean for piping)
 * - Shows tool name centered below the banner
 * - Shows version number
 * - Skipped entirely in quiet mode or non-TTY (piping)
 *
 * @param {string} toolName - Name of the CLI tool (e.g., 'sbb-getbbox')
 * @param {Object} [options={}] - Configuration options
 * @param {boolean} [options.quiet=false] - Skip banner in quiet mode
 * @param {boolean} [options.json=false] - Skip banner in JSON output mode
 * @param {boolean} [options.forceShow=false] - Show even if not TTY
 * @returns {void}
 *
 * @example
 * // At start of CLI tool
 * printBanner('sbb-getbbox', { quiet: flags.quiet, json: flags.json });
 */
function printBanner(toolName, options = {}) {
  const { quiet = false, json = false, forceShow = false } = options;

  // WHY: Skip banner in quiet/json modes or when not a TTY (piping)
  // Banner is informational only and should not pollute machine-readable output
  if (quiet || json) return;
  if (!forceShow && !process.stderr.isTTY) return;

  // Load banner from file (cached after first read)
  if (cachedBanner === null) {
    try {
      cachedBanner = fs.readFileSync(BANNER_PATH, 'utf8');
    } catch {
      // WHY: Banner file missing is not fatal - just skip the banner
      cachedBanner = '';
    }
  }

  if (!cachedBanner) return;

  const version = getPackageVersion();

  // Print banner to stderr so stdout remains clean for piping
  console.error('');
  console.error(cachedBanner);
  console.error(`  ${toolName} v${version}`);
  console.error('');
}

/**
 * Formats a success message with optional emoji.
 *
 * @param {string} message - Success message
 * @returns {string} Formatted message
 */
function formatSuccess(message) {
  return `✓ ${message}`;
}

/**
 * Formats an error message with optional emoji.
 *
 * @param {string} message - Error message
 * @returns {string} Formatted message
 */
function formatError(message) {
  return `✗ ${message}`;
}

/**
 * Formats an info message with optional emoji.
 *
 * @param {string} message - Info message
 * @returns {string} Formatted message
 */
function formatInfo(message) {
  return `ℹ ${message}`;
}

/**
 * Formats a warning message with optional emoji.
 *
 * @param {string} message - Warning message
 * @returns {string} Formatted message
 */
function formatWarning(message) {
  return `⚠ ${message}`;
}

/**
 * Prints a success message to stdout.
 *
 * @param {string} message - Success message
 */
function printSuccess(message) {
  console.log(formatSuccess(message));
}

/**
 * Prints an error message to stderr.
 *
 * @param {string} message - Error message
 */
function printError(message) {
  console.error(formatError(message));
}

/**
 * Prints an info message to stdout.
 *
 * @param {string} message - Info message
 */
function printInfo(message) {
  console.log(formatInfo(message));
}

/**
 * Prints a warning message to stderr.
 *
 * @param {string} message - Warning message
 */
function printWarning(message) {
  console.error(formatWarning(message));
}

/**
 * Formats a hint message with lightbulb indicator.
 *
 * @param {string} message - Hint message
 * @returns {string} Formatted message
 */
function formatHint(message) {
  return `💡 ${message}`;
}

/**
 * Prints a hint/guidance message to stderr.
 * Used to provide helpful suggestions when errors occur.
 *
 * @param {string} message - Hint message
 */
function printHint(message) {
  console.error(formatHint(message));
}

/**
 * Wraps an error with additional context.
 * Useful for adding information about what operation was being performed.
 *
 * @param {Error} originalError - The original error
 * @param {string} context - Additional context about what was happening
 * @returns {Error} New error with context prepended
 *
 * @example
 * try {
 *   await processFile(file);
 * } catch (err) {
 *   throw wrapError(err, `While processing ${file}`);
 * }
 */
function wrapError(originalError, context) {
  // VALIDATION: Check for null/undefined parameters
  // WHY: Both parameters are required for proper error wrapping
  if (typeof context !== 'string' || !context) {
    context = 'Unknown context';
  }
  // VALIDATION: Check for null/undefined error object
  // WHY: Accessing .message on null/undefined causes TypeError
  // Include context even when error is null to preserve debugging information
  if (!originalError) return new Error(`${context}: Unknown error`);

  // SAFETY: Handle non-Error objects (e.g., thrown strings, numbers)
  // WHY: Accessing .message on non-Error objects returns undefined
  const errorMessage =
    originalError instanceof Error ? originalError.message : String(originalError);
  const wrappedMessage = `${context}: ${errorMessage}`;
  const wrapped = new Error(wrappedMessage);
  wrapped.cause = originalError;

  // Preserve error code and other properties from SVGBBoxError
  if (originalError instanceof SVGBBoxError) {
    // @ts-ignore - Dynamic properties for error wrapping
    wrapped.code = originalError.code;
    // @ts-ignore - Dynamic properties for error wrapping
    wrapped.details = originalError.details;
    // @ts-ignore - Dynamic properties for error wrapping
    wrapped.exitCode = originalError.exitCode;
    // @ts-ignore - Dynamic properties for error wrapping
    wrapped.guidance = originalError.guidance;
  }

  return wrapped;
}

/**
 * Gets the appropriate exit code for an error.
 *
 * @param {Error} error - The error
 * @returns {number} Exit code
 */
function getExitCode(error) {
  // Check for explicit exitCode on error
  // @ts-ignore - Dynamic exitCode property from SVGBBoxError or wrapped errors
  if (error && typeof error.exitCode === 'number') {
    // @ts-ignore - Dynamic exitCode property
    return error.exitCode;
  }

  // Check for SVGBBoxError code mapping
  if (error instanceof SVGBBoxError) {
    const code = error.code;

    // Map error codes to exit codes
    if (code === 'VALIDATION_ERROR') return EXIT_CODES.INVALID_ARGUMENTS;
    if (code === 'FILESYSTEM_ERROR') return EXIT_CODES.FILE_NOT_FOUND;
    if (code === 'SECURITY_ERROR') return EXIT_CODES.SECURITY_VIOLATION;
    if (code === 'BROWSER_ERROR') return EXIT_CODES.BROWSER_LAUNCH_FAILED;
    if (code === 'CONFIG_ERROR') return EXIT_CODES.CONFIG_INVALID;
    if (code === 'PROCESSING_ERROR') return EXIT_CODES.SVG_PROCESSING_ERROR;
  }

  // Check for common Node.js error codes
  // @ts-ignore - Node.js errors have code property but not typed on base Error
  if (error && error.code) {
    // @ts-ignore - Dynamic code property from Node.js errors
    if (error.code === 'ENOENT') return EXIT_CODES.FILE_NOT_FOUND;
    // @ts-ignore - Dynamic code property from Node.js errors
    if (error.code === 'EACCES') return EXIT_CODES.PERMISSION_DENIED;
    // @ts-ignore - Dynamic code property from Node.js errors
    if (error.code === 'ETIMEDOUT') return EXIT_CODES.BROWSER_TIMEOUT;
  }

  // Default to general error
  return EXIT_CODES.GENERAL_ERROR;
}

/**
 * Gets a guidance message for an error if available.
 *
 * @param {Error} error - The error
 * @returns {string|null} Guidance message or null
 */
function getGuidance(error) {
  // Check for explicit guidance on error
  // @ts-ignore - Dynamic guidance property from SVGBBoxError
  if (error && error.guidance) {
    // @ts-ignore - Dynamic guidance property
    return error.guidance;
  }

  // Generate guidance based on error message
  const msg = error && error.message ? error.message.toLowerCase() : '';

  if (
    msg.includes('no usable browser') ||
    (msg.includes('could not find') && msg.includes('browser'))
  ) {
    return 'Try running: bun run install-browsers';
  }
  if (msg.includes('enoent') || msg.includes('no such file')) {
    return 'Check that the file path is correct and the file exists.';
  }
  if (msg.includes('permission denied') || msg.includes('eacces')) {
    return 'Check file permissions or try running with elevated privileges.';
  }
  if (msg.includes('timeout')) {
    return 'The operation timed out. Try again or increase timeout settings.';
  }
  if (msg.includes('inkscape')) {
    return 'Inkscape is required for this operation. Install from: https://inkscape.org/';
  }

  return null;
}

// ============================================================================
// PROGRESS INDICATORS
// ============================================================================

/**
 * Simple progress indicator for long-running operations.
 *
 * @param {string} message - Operation description
 * @returns {Object} Progress indicator object with update() and done() methods
 *
 * @example
 * const progress = createProgress('Processing files');
 * for (let i = 0; i < 100; i++) {
 *   progress.update(`${i + 1}/100`);
 *   await processFile(files[i]);
 * }
 * progress.done('All files processed');
 */
function createProgress(message) {
  let lastLine = '';

  return {
    /**
     * Updates the progress message.
     *
     * @param {string} status - Current status
     */
    update(status) {
      // Clear previous line
      if (lastLine) {
        process.stdout.write('\r' + ' '.repeat(lastLine.length) + '\r');
      }

      // Write new line
      const line = `${message}... ${status}`;
      process.stdout.write(line);
      lastLine = line;
    },

    /**
     * Marks progress as complete.
     *
     * @param {string} [finalMessage] - Final success message
     */
    done(finalMessage) {
      // Clear progress line
      if (lastLine) {
        process.stdout.write('\r' + ' '.repeat(lastLine.length) + '\r');
      }

      // Print final message
      if (finalMessage) {
        printSuccess(finalMessage);
      }
    }
  };
}

// ============================================================================
// JSON OUTPUT UTILITIES
// ============================================================================

/**
 * Default JSON indentation for human-readable output.
 * WHY: Centralized constant prevents magic numbers scattered in code.
 * DO NOT: Hardcode indent values in individual functions.
 *
 * @type {number}
 */
const JSON_INDENT_SPACES = 2;

/**
 * Writes JSON data to stdout or a file with comprehensive error handling.
 *
 * FEATURES:
 * - Supports `-` as stdout (Unix convention: `cat -`, `curl -o -`)
 * - Validates output path before writing
 * - Handles EPIPE gracefully (broken pipe when piping to `head`, etc.)
 * - Handles circular references in data (JSON.stringify can throw)
 * - Expanded allowed directories: cwd + tmpdir (for scripts)
 * - Proper feedback: success message for files, silent for stdout (allows piping)
 *
 * ERROR HANDLING:
 * - EPIPE: Silent exit (expected when piped to tools that close early)
 * - Circular JSON: Clear error message explaining the issue
 * - Invalid path: Validation error with allowed directories listed
 * - Write failure: Filesystem error with details
 *
 * WHY THIS FUNCTION EXISTS (DRY PRINCIPLE):
 * This replaces duplicate saveJSON implementations in sbb-getbbox.cjs,
 * sbb-inkscape-getbbox.cjs, and sbb-chrome-getbbox.cjs. Single source of truth
 * ensures consistent behavior and centralized bug fixes.
 *
 * DO NOT:
 * - Add duplicate saveJSON functions to CLI tools
 * - Hardcode allowed directories - use this function's defaults
 * - Mix stdout JSON with console.log messages (breaks piping)
 *
 * @param {Object} data - Data to serialize as JSON (must be JSON-serializable)
 * @param {string} outputPath - Output path or `-` for stdout
 * @param {Object} [options={}] - Configuration options
 * @param {string[]} [options.requiredExtensions=['.json']] - Required file extensions
 * @param {string[]} [options.allowedDirs] - Override default allowed directories
 * @param {boolean} [options.compact=false] - Use compact JSON (no indentation)
 * @param {boolean} [options.silent=false] - Suppress success message for file writes
 * @returns {void}
 * @throws {ValidationError} If outputPath is invalid or outside allowed directories
 * @throws {FileSystemError} If file write fails
 * @throws {Error} If data contains circular references
 *
 * @example
 * // Write to file
 * writeJSONOutput(results, 'output.json');
 * // Output: "✓ JSON saved to: /path/to/output.json"
 *
 * @example
 * // Write to stdout for piping
 * writeJSONOutput(results, '-');
 * // Output goes to stdout, no success message (allows clean piping)
 *
 * @example
 * // Compact output for smaller files
 * writeJSONOutput(results, 'output.json', { compact: true });
 */
function writeJSONOutput(data, outputPath, options = {}) {
  const {
    requiredExtensions = ['.json'],
    allowedDirs = null, // null = use defaults
    compact = false,
    silent = false
  } = options;

  // VALIDATION: Check for null/undefined/empty outputPath
  // WHY: Fail fast with clear error instead of cryptic downstream failure
  // DO NOT: Skip this check - empty strings would create files named ""
  if (!outputPath || typeof outputPath !== 'string') {
    throw new (require('./security-utils.cjs').ValidationError)(
      'Output path is required and must be a non-empty string',
      { received: typeof outputPath, value: outputPath }
    );
  }

  // VALIDATION: Check for whitespace-only path
  // WHY: "   " would pass truthy check but is clearly invalid
  const trimmedPath = outputPath.trim();
  if (trimmedPath.length === 0) {
    throw new (require('./security-utils.cjs').ValidationError)(
      'Output path cannot be empty or whitespace-only',
      { received: outputPath }
    );
  }

  // SERIALIZATION: Convert data to JSON string
  // WHY: Do this BEFORE any I/O to fail fast on circular references
  // DO NOT: Catch and silently ignore stringify errors
  let jsonString;
  try {
    const indent = compact ? undefined : JSON_INDENT_SPACES;
    jsonString = JSON.stringify(data, null, indent);
  } catch (err) {
    // Type guard: ensure err is an Error for proper property access
    const errorMessage = err instanceof Error ? err.message : String(err);
    // Circular reference or other serialization error
    // WHY: Provide clear explanation instead of cryptic "Converting circular structure"
    if (errorMessage.includes('circular')) {
      throw new Error(
        'Cannot serialize data to JSON: circular reference detected.\n' +
          'Hint: Check that your data structure does not contain self-references.'
      );
    }
    throw new Error(`Failed to serialize data to JSON: ${errorMessage}`);
  }

  // STDOUT MODE: Write to process.stdout
  // WHY: Unix convention - `-` means stdout (allows piping: tool --json - | jq)
  // DO NOT: Print success messages to stdout - they break piping
  if (trimmedPath === '-') {
    try {
      // Use write() not console.log() to avoid extra newline handling issues
      // Add trailing newline for proper stream termination
      process.stdout.write(jsonString + '\n');
    } catch (err) {
      // Type guard: NodeJS errors have 'code' property for system errors
      const nodeErr = /** @type {NodeJS.ErrnoException} */ (err);
      const errorMessage = err instanceof Error ? err.message : String(err);
      // EPIPE: The pipe was closed by the receiving process (e.g., `head -1`)
      // WHY: This is expected behavior, not an error - exit silently
      // DO NOT: Print error message or exit with non-zero code for EPIPE
      if (nodeErr.code === 'EPIPE') {
        // Silent exit - this is expected when piping to tools that close early
        // The EPIPE handler in setupErrorHandlers will handle process exit
        return;
      }
      // Re-throw other errors (actual write failures)
      throw new (require('./security-utils.cjs').FileSystemError)(
        `Failed to write JSON to stdout: ${errorMessage}`,
        { code: nodeErr.code }
      );
    }
    // No success message for stdout - allows clean piping
    return;
  }

  // FILE MODE: Validate path and write to file
  // Import security utilities
  const { validateOutputPath, writeFileSafe } = require('./security-utils.cjs');
  const os = require('os');

  // Build allowed directories list
  // WHY: Include cwd (where user ran command) and tmpdir (for scripts)
  // DO NOT: Remove tmpdir - scripts need to write to temp directories
  let effectiveAllowedDirs = allowedDirs;
  if (!effectiveAllowedDirs) {
    // Default: current working directory + OS temp directory
    // Use try/catch because these CAN throw in edge cases:
    // - process.cwd(): if current directory was deleted
    // - os.tmpdir(): if TMPDIR env var points to non-existent path
    const dirs = [];

    try {
      dirs.push(process.cwd());
    } catch (err) {
      // Type guard: ensure err is an Error for proper property access
      const errorMessage = err instanceof Error ? err.message : String(err);
      // Current directory inaccessible (deleted?)
      // WHY: Log warning but continue - tmpdir might still work
      printWarning(`Cannot access current directory: ${errorMessage}`);
    }

    try {
      dirs.push(os.tmpdir());
    } catch (err) {
      // Type guard: ensure err is an Error for proper property access
      const errorMessage = err instanceof Error ? err.message : String(err);
      // Temp directory inaccessible
      printWarning(`Cannot access temp directory: ${errorMessage}`);
    }

    // Ensure we have at least one allowed directory
    // WHY: Fail fast with clear error instead of cryptic validation failure
    if (dirs.length === 0) {
      throw new (require('./security-utils.cjs').FileSystemError)(
        'Cannot determine any allowed directories for JSON output.\n' +
          'Both current directory and temp directory are inaccessible.',
        { cwd: 'inaccessible', tmpdir: 'inaccessible' }
      );
    }

    effectiveAllowedDirs = dirs;
  }

  // SECURITY: Validate output path
  // WHY: Prevents path traversal attacks and writes outside allowed directories
  // DO NOT: Skip validation - security is non-negotiable
  const safePath = validateOutputPath(trimmedPath, {
    requiredExtensions,
    allowedDirs: effectiveAllowedDirs
  });

  // WRITE: Use writeFileSafe which creates parent directories if needed
  // WHY: User shouldn't have to manually create directories
  writeFileSafe(safePath, jsonString, 'utf8');

  // SUCCESS FEEDBACK: Print to stderr for files (allows stdout for other output)
  // WHY: Feedback is important for interactive use, but use stderr to not pollute stdout
  // DO NOT: Use console.log for success - it goes to stdout and can break scripts
  if (!silent) {
    printSuccess(`JSON saved to: ${safePath}`);
  }
}

// ============================================================================
// EXPORTS
// ============================================================================

module.exports = {
  // Error handling
  setupErrorHandlers,
  runCLI,
  wrapError,
  getExitCode,
  getGuidance,

  // Argument parsing
  createArgParser,
  createModeArgParser,
  // WHY exported (TRDD-KQNXEFDV): the tools with their own argument loop reuse it.
  isMissingFlagValue,
  // WHY exported (TRDD-HYW6HHP5): sbb-compare and sbb-extract parse --fbf-frame with
  // it; sbb-getbbox still parses it as a number (open, see the TRDD).
  parseFrameNumberFlag,

  // Output formatting
  printBanner,
  formatSuccess,
  formatError,
  formatInfo,
  formatWarning,
  formatHint,
  printSuccess,
  printError,
  printInfo,
  printWarning,
  printHint,

  // Progress
  createProgress,

  // JSON output
  writeJSONOutput,
  JSON_INDENT_SPACES,

  // CLI Reference
  printCLIReference
};

// ============================================================================
// CLI COMMANDS REFERENCE
// ============================================================================

/**
 * Comprehensive CLI commands reference table.
 * Used when users accidentally run this module directly or need command help.
 */
const CLI_COMMANDS_REFERENCE = `
╔══════════════════════════════════════════════════════════════════════════════╗
║                         SVG-BBOX CLI COMMANDS REFERENCE                      ║
╚══════════════════════════════════════════════════════════════════════════════╝

This toolkit provides 12 command-line tools for SVG bounding box operations.
Run each tool with --help for detailed usage information.

┌─────────────────────────────────────────────────────────────────────────────┐
│ CORE TOOLS (Our Visual BBox Algorithm - Recommended)                       │
├──────────────────────┬──────────────────────────────────────────────────────┤
│ sbb-getbbox          │ Get pixel-accurate visual bounding box              │
│                      │ Example: npx sbb-getbbox input.svg --json           │
├──────────────────────┼──────────────────────────────────────────────────────┤
│ sbb-extract          │ List/rename/extract/export SVG objects              │
│                      │ Example: npx sbb-extract input.svg --list           │
├──────────────────────┼──────────────────────────────────────────────────────┤
│ sbb-svg2png          │ Render SVG to PNG with accurate bbox                │
│                      │ Example: npx sbb-svg2png input.svg output.png       │
├──────────────────────┼──────────────────────────────────────────────────────┤
│ sbb-fix-viewbox      │ Repair missing/broken viewBox attributes            │
│                      │ Example: npx sbb-fix-viewbox broken.svg fixed.svg   │
├──────────────────────┼──────────────────────────────────────────────────────┤
│ sbb-compare          │ Visual diff between two SVG files                   │
│                      │ Example: npx sbb-compare a.svg b.svg diff.png       │
├──────────────────────┼──────────────────────────────────────────────────────┤
│ sbb-test             │ Test bbox accuracy across methods                   │
│                      │ Example: npx sbb-test input.svg --verbose           │
└──────────────────────┴──────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│ CHROME COMPARISON TOOLS (Chrome's .getBBox() - for comparison)             │
├──────────────────────┬──────────────────────────────────────────────────────┤
│ sbb-chrome-getbbox   │ Get bbox using Chrome's native .getBBox()           │
│                      │ Example: npx sbb-chrome-getbbox input.svg --json    │
├──────────────────────┼──────────────────────────────────────────────────────┤
│ sbb-chrome-extract   │ Extract objects using Chrome's .getBBox()           │
│                      │ Example: npx sbb-chrome-extract input.svg --id x    │
└──────────────────────┴──────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│ INKSCAPE TOOLS (Requires Inkscape installed)                               │
├──────────────────────┬──────────────────────────────────────────────────────┤
│ sbb-inkscape-getbbox │ Get bbox using Inkscape CLI                         │
│                      │ Example: npx sbb-inkscape-getbbox input.svg --json  │
├──────────────────────┼──────────────────────────────────────────────────────┤
│ sbb-inkscape-extract │ Extract by ID using Inkscape                        │
│                      │ Example: npx sbb-inkscape-extract input.svg --id x  │
├──────────────────────┼──────────────────────────────────────────────────────┤
│ sbb-inkscape-text2path│ Convert text elements to paths                     │
│                      │ Example: npx sbb-inkscape-text2path in.svg out.svg  │
├──────────────────────┼──────────────────────────────────────────────────────┤
│ sbb-inkscape-svg2png │ Export SVG to PNG using Inkscape                    │
│                      │ Example: npx sbb-inkscape-svg2png in.svg out.png    │
└──────────────────────┴──────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────────────────────────┐
│ MAIN HELP COMMAND                                                          │
├──────────────────────┬──────────────────────────────────────────────────────┤
│ svg-bbox             │ Interactive help menu for all tools                 │
│                      │ Example: npx svg-bbox --help                        │
└──────────────────────┴──────────────────────────────────────────────────────┘

NAMING CONVENTION:
  sbb-<function>           Our reliable visual bbox algorithm
  sbb-chrome-<function>    Chrome's .getBBox() method (for comparison)
  sbb-inkscape-<function>  Inkscape tools (requires Inkscape installed)

MORE INFO:
  Documentation: https://github.com/Emasoft/SVG-BBOX
  Run any command with --help for detailed usage.
`;

/**
 * Prints the CLI commands reference to stdout.
 * Can be used by any script to show available commands.
 */
function printCLIReference() {
  console.log(CLI_COMMANDS_REFERENCE);
}

// ============================================================================
// DIRECT EXECUTION HANDLER
// ============================================================================

// Detect if this module is being run directly (not imported)
// WHY: Users may accidentally try to run cli-utils.cjs thinking it's a launcher
// This provides helpful guidance instead of confusing errors
if (require.main === module) {
  const args = process.argv.slice(2);

  // Handle --help, -h, or no arguments
  if (args.length === 0 || args[0] === '--help' || args[0] === '-h') {
    console.log(`
╔══════════════════════════════════════════════════════════════════════════════╗
║                              IMPORTANT NOTICE                                ║
╚══════════════════════════════════════════════════════════════════════════════╝

  This file (cli-utils.cjs) is a LIBRARY MODULE, not a command-line tool.
  It provides shared utilities used by the SVG-BBOX CLI tools.

  You cannot run this file directly to use SVG-BBOX functionality.
  Instead, use one of the CLI tools listed below.
`);
    printCLIReference();
    process.exit(0);
  }

  // Handle --version, -v
  if (args[0] === '--version' || args[0] === '-v') {
    try {
      const pkg = require('../package.json');
      console.log(`svg-bbox v${pkg.version} (cli-utils module)`);
    } catch {
      console.log('svg-bbox (version unknown)');
    }
    process.exit(0);
  }

  // Any other argument - show error with guidance
  console.error(`
Error: cli-utils.cjs is a library module, not an executable tool.

You tried to run: node lib/cli-utils.cjs ${args.join(' ')}

This module provides shared utilities for the SVG-BBOX CLI tools.
It cannot be used directly as a command-line tool.
`);
  printCLIReference();
  process.exit(1);
}
