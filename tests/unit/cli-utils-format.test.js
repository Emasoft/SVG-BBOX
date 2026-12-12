/**
 * Output-formatting, error-classification and JSON-output helpers of
 * lib/cli-utils.cjs.
 *
 * Covered: formatSuccess/formatError/formatInfo/formatWarning/formatHint,
 * getExitCode (every branch), getGuidance (every branch + precedence),
 * wrapError (context/null/non-Error/SVGBBoxError property copy),
 * writeJSONOutput (validation, serialisation errors, stdout mode incl. EPIPE,
 * file mode incl. nested dirs, compact, silent, extension and allowedDirs),
 * createProgress, printCLIReference.
 *
 * Not covered (documented gap): the writeJSONOutput branches where
 * process.cwd() or os.tmpdir() throw — they need a deleted cwd / broken TMPDIR.
 *
 * Skipped tests: two name library defects, one an unresolved doc/behaviour
 * mismatch (see each it.skip comment).
 */

import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
// WHY createRequire for both: instanceof SVGBBoxError inside cli-utils only
// holds when the test uses the same CommonJS module instance.
const {
  formatSuccess,
  formatError,
  formatInfo,
  formatWarning,
  formatHint,
  getExitCode,
  getGuidance,
  wrapError,
  writeJSONOutput,
  createProgress,
  printCLIReference
} = require('../../lib/cli-utils.cjs');
const {
  EXIT_CODES,
  SVGBBoxError,
  ValidationError,
  FileSystemError,
  SecurityError,
  BrowserError,
  ConfigError,
  ProcessingError
} = require('../../lib/security-utils.cjs');

afterEach(() => {
  vi.restoreAllMocks();
});

describe('format helpers', () => {
  it.each([
    [formatSuccess, '✓ Saved 3 bboxes to out.json'],
    [formatError, '✗ Saved 3 bboxes to out.json'],
    [formatInfo, 'ℹ Saved 3 bboxes to out.json'],
    [formatWarning, '⚠ Saved 3 bboxes to out.json'],
    [formatHint, '💡 Saved 3 bboxes to out.json']
  ])('%o prefixes its symbol and one space', (fn, expected) => {
    expect(fn('Saved 3 bboxes to out.json')).toBe(expected);
  });

  it('keeps multi-line messages verbatim after the prefix', () => {
    expect(formatError('line one\nline two')).toBe('✗ line one\nline two');
  });
});

describe('getExitCode', () => {
  it('returns an explicit numeric exitCode, including 0', () => {
    expect(getExitCode(Object.assign(new Error('x'), { exitCode: 7 }))).toBe(7);
    expect(getExitCode(Object.assign(new Error('x'), { exitCode: 0 }))).toBe(0);
  });

  it('ignores a non-numeric exitCode', () => {
    expect(getExitCode(Object.assign(new Error('x'), { exitCode: '7' }))).toBe(
      EXIT_CODES.GENERAL_ERROR
    );
  });

  it.each([
    [new ValidationError('bad width'), 10],
    [new FileSystemError('cannot read'), 20],
    [new SecurityError('traversal'), 60],
    [new SVGBBoxError('x', 'BROWSER_ERROR'), 30],
    [new SVGBBoxError('x', 'CONFIG_ERROR'), 51],
    [new SVGBBoxError('x', 'PROCESSING_ERROR'), 40],
    [new BrowserError('launch failed'), 30],
    [new ConfigError('bad config'), 51],
    [new ProcessingError('bbox failed'), 40]
  ])('maps %s to %i', (err, code) => {
    expect(getExitCode(err)).toBe(code);
  });

  it('maps an SVGBBoxError with an unknown code to GENERAL_ERROR', () => {
    expect(getExitCode(new SVGBBoxError('x'))).toBe(1);
  });

  it.each([
    ['ENOENT', 20],
    ['EACCES', 24],
    ['ETIMEDOUT', 31],
    ['EPERM', 1]
  ])('maps a Node.js %s error to %i', (code, exit) => {
    expect(getExitCode(Object.assign(new Error(`${code}: op failed`), { code }))).toBe(exit);
  });

  it('returns GENERAL_ERROR for a plain Error, null and undefined', () => {
    expect(getExitCode(new Error('boom'))).toBe(1);
    expect(getExitCode(null)).toBe(1);
    expect(getExitCode(undefined)).toBe(1);
  });
});

describe('getGuidance', () => {
  it('returns explicit guidance before any message heuristic', () => {
    const err = new BrowserError('Browser timeout after 30s');
    expect(getGuidance(err)).toBe(
      'The browser operation timed out. Try increasing the timeout or check system resources.'
    );
  });

  it.each([
    ['No usable browser found', 'Try running: bun run install-browsers'],
    ['Could not find Chrome browser binary', 'Try running: bun run install-browsers'],
    [
      "ENOENT: no such file or directory, open 'a.svg'",
      'Check that the file path is correct and the file exists.'
    ],
    [
      'open a.svg: Permission denied',
      'Check file permissions or try running with elevated privileges.'
    ],
    ['EACCES on output', 'Check file permissions or try running with elevated privileges.'],
    [
      'Navigation Timeout exceeded',
      'The operation timed out. Try again or increase timeout settings.'
    ],
    ['inkscape timeout', 'The operation timed out. Try again or increase timeout settings.'],
    [
      'Could not find Inkscape',
      'Inkscape is required for this operation. Install from: https://inkscape.org/'
    ]
  ])('message %j -> guidance', (message, expected) => {
    expect(getGuidance(new Error(message))).toBe(expected);
  });

  it('returns null when nothing matches or the error is empty', () => {
    expect(getGuidance(new Error('unexpected token in path data'))).toBeNull();
    expect(getGuidance(null)).toBeNull();
    expect(getGuidance({})).toBeNull();
  });
});

describe('wrapError', () => {
  it('prefixes the context and keeps the original as cause', () => {
    const original = Object.assign(new Error("ENOENT: no such file 'in.svg'"), { code: 'ENOENT' });
    const wrapped = wrapError(original, 'While processing in.svg');
    expect(wrapped).toBeInstanceOf(Error);
    expect(wrapped.message).toBe("While processing in.svg: ENOENT: no such file 'in.svg'");
    expect(wrapped.cause).toBe(original);
    expect(wrapped.cause.code).toBe('ENOENT');
  });

  it('stringifies a non-Error throw', () => {
    const wrapped = wrapError('disk full', 'Saving out.json');
    expect(wrapped.message).toBe('Saving out.json: disk full');
    expect(wrapped.cause).toBe('disk full');
    expect(wrapError(42, 'Parsing').message).toBe('Parsing: 42');
  });

  it('builds an Unknown error when the original is missing', () => {
    const wrapped = wrapError(null, 'Loading config');
    expect(wrapped.message).toBe('Loading config: Unknown error');
    expect(wrapped.cause).toBeUndefined();
  });

  it.each([[undefined], [''], [123]])('falls back to Unknown context for context %j', (ctx) => {
    expect(wrapError(new Error('boom'), ctx).message).toBe('Unknown context: boom');
  });

  it('copies code, details, exitCode and guidance from an SVGBBoxError', () => {
    const original = new BrowserError('No usable browser found', { browser: 'chrome' });
    const wrapped = wrapError(original, 'Launching renderer');
    expect(wrapped.message).toBe('Launching renderer: No usable browser found');
    expect(wrapped.code).toBe('BROWSER_ERROR');
    expect(wrapped.details).toEqual({ browser: 'chrome' });
    expect(wrapped.exitCode).toBe(30);
    expect(wrapped.guidance).toBe('Try running: bun run install-browsers');
    expect(getExitCode(wrapped)).toBe(30);
    expect(getGuidance(wrapped)).toBe('Try running: bun run install-browsers');
  });

  it('keeps ConfigError and ProcessingError exit codes through wrapping', () => {
    expect(getExitCode(wrapError(new ConfigError('bad', { setting: 'margin' }), 'ctx'))).toBe(51);
    expect(getExitCode(wrapError(new ProcessingError('no viewBox'), 'ctx'))).toBe(40);
  });

  // BUG (lib/cli-utils.cjs wrapError + getExitCode): wrapError copies `code`
  // but the wrapper is a plain Error, so getExitCode's SVGBBoxError code map
  // (instanceof check) no longer applies: a wrapped ValidationError exits 1,
  // not 10 (same for FileSystemError 20 and SecurityError 60).
  it.skip('keeps the ValidationError exit code through wrapping', () => {
    expect(getExitCode(wrapError(new ValidationError('bad width'), 'Parsing args'))).toBe(10);
  });
});

describe('writeJSONOutput', () => {
  /** @type {string} */
  let tmpRoot;
  const data = {
    'rect-1': { x: 10.5, y: 20, width: 100, height: 50 },
    'text-title': { x: 0, y: -3.25, width: 240.75, height: 31 },
    meta: { file: 'drawing.svg', elements: ['rect-1', 'text-title'] }
  };

  beforeEach(() => {
    // WHY realpath: on macOS os.tmpdir() is under the /var -> /private/var
    // symlink; see the skipped test below for the bug that exposes.
    tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'cliu-json-')));
  });

  afterEach(() => {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it.each([[undefined], [null], [''], [42]])('rejects output path %j', (p) => {
    expect(() => writeJSONOutput(data, p)).toThrow(
      'Output path is required and must be a non-empty string'
    );
  });

  it('rejects a whitespace-only path as ValidationError', () => {
    let caught;
    try {
      writeJSONOutput(data, '   ');
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ValidationError);
    expect(caught.message).toBe('Output path cannot be empty or whitespace-only');
  });

  it('explains circular references before any I/O', () => {
    const cyclic = { id: 'g1', children: [] };
    cyclic.children.push(cyclic);
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    expect(() => writeJSONOutput(cyclic, '-')).toThrow(
      'Cannot serialize data to JSON: circular reference detected.'
    );
    expect(write).not.toHaveBeenCalled();
  });

  it('reports other serialisation failures', () => {
    expect(() => writeJSONOutput({ big: 10n }, '-')).toThrow(/^Failed to serialize data to JSON: /);
  });

  it('writes indented JSON plus newline to stdout for "-" (trimmed), with no message', () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    writeJSONOutput(data, ' - ');
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0][0]).toBe(JSON.stringify(data, null, 2) + '\n');
    expect(log).not.toHaveBeenCalled();
  });

  it('writes compact JSON to stdout', () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    writeJSONOutput(data, '-', { compact: true });
    expect(write.mock.calls[0][0]).toBe(JSON.stringify(data) + '\n');
  });

  it('returns silently on EPIPE', () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => {
      throw Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });
    });
    expect(() => writeJSONOutput(data, '-')).not.toThrow();
  });

  it('wraps other stdout failures in FileSystemError', () => {
    vi.spyOn(process.stdout, 'write').mockImplementation(() => {
      throw Object.assign(new Error('write EIO'), { code: 'EIO' });
    });
    let caught;
    try {
      writeJSONOutput(data, '-');
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(FileSystemError);
    expect(caught.message).toBe('Failed to write JSON to stdout: write EIO');
    expect(caught.details).toEqual({ code: 'EIO' });
  });

  it('writes a file in nested new dirs and reports the saved path', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const target = path.join(tmpRoot, 'nested', 'deeper', 'bboxes.json');
    writeJSONOutput(data, target);
    expect(fs.readFileSync(target, 'utf8')).toBe(JSON.stringify(data, null, 2));
    expect(JSON.parse(fs.readFileSync(target, 'utf8'))).toEqual(data);
    const messages = [...log.mock.calls, ...errSpy.mock.calls].map((c) => c[0]);
    expect(messages).toEqual([`✓ JSON saved to: ${target}`]);
  });

  // UNRESOLVED DOC/BEHAVIOUR MISMATCH (lib/cli-utils.cjs writeJSONOutput):
  // its inline comment says the file success message goes to stderr ("DO NOT:
  // Use console.log"), but it calls printSuccess, documented and implemented
  // as stdout (console.log). Which one is intended is for the owner to decide;
  // this skip asserts the comment's reading, the passing test above is
  // channel-agnostic.
  it.skip('prints the file success message on stderr, not stdout', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const target = path.join(tmpRoot, 'out.json');
    writeJSONOutput(data, target);
    expect(log).not.toHaveBeenCalled();
    expect(errSpy).toHaveBeenCalledWith(`✓ JSON saved to: ${target}`);
  });

  it('writes compact JSON silently when asked', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const target = path.join(tmpRoot, 'compact.json');
    writeJSONOutput(data, target, { compact: true, silent: true });
    expect(fs.readFileSync(target, 'utf8')).toBe(JSON.stringify(data));
    expect(log).not.toHaveBeenCalled();
    expect(errSpy).not.toHaveBeenCalled();
  });

  it('accepts an upper-case .JSON extension', () => {
    const target = path.join(tmpRoot, 'UPPER.JSON');
    writeJSONOutput(data, target, { silent: true });
    expect(fs.existsSync(target)).toBe(true);
  });

  it('rejects a wrong extension and writes nothing', () => {
    const target = path.join(tmpRoot, 'bboxes.txt');
    expect(() => writeJSONOutput(data, target, { silent: true })).toThrow(
      'Invalid file extension. Expected: .json'
    );
    expect(fs.existsSync(target)).toBe(false);
  });

  it('honours custom requiredExtensions', () => {
    const target = path.join(tmpRoot, 'bboxes.geojson');
    writeJSONOutput(data, target, { silent: true, requiredExtensions: ['.geojson'] });
    expect(JSON.parse(fs.readFileSync(target, 'utf8'))).toEqual(data);
  });

  it('rejects a path outside explicit allowedDirs and writes nothing', () => {
    const allowed = path.join(tmpRoot, 'allowed');
    const other = path.join(tmpRoot, 'other');
    fs.mkdirSync(allowed);
    fs.mkdirSync(other);
    const target = path.join(other, 'bboxes.json');
    expect(() => writeJSONOutput(data, target, { silent: true, allowedDirs: [allowed] })).toThrow(
      'File path outside allowed directories'
    );
    expect(fs.existsSync(target)).toBe(false);
    writeJSONOutput(data, path.join(allowed, 'ok.json'), { silent: true, allowedDirs: [allowed] });
    expect(fs.existsSync(path.join(allowed, 'ok.json'))).toBe(true);
  });

  it('rejects shell metacharacters in the path', () => {
    expect(() => writeJSONOutput(data, path.join(tmpRoot, 'a;rm.json'), { silent: true })).toThrow(
      'Invalid file path: contains shell metacharacters'
    );
  });

  // BUG (lib/security-utils.cjs validateFilePath, used by writeJSONOutput):
  // allowed dirs are realpath'd but a not-yet-existing target is not, so on
  // macOS (os.tmpdir() under the /var -> /private/var symlink) a path built
  // from os.tmpdir() is rejected with "File path outside allowed
  // directories", although the doc says tmpdir is allowed by default.
  it.skip('accepts a path under the unresolved os.tmpdir() by default', () => {
    const raw = fs.mkdtempSync(path.join(os.tmpdir(), 'cliu-raw-'));
    try {
      writeJSONOutput(data, path.join(raw, 'out.json'), { silent: true });
      expect(fs.existsSync(path.join(raw, 'out.json'))).toBe(true);
    } finally {
      fs.rmSync(raw, { recursive: true, force: true });
    }
  });
});

describe('createProgress', () => {
  it('writes, clears and replaces the status line, then prints success', () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const progress = createProgress('Processing files');
    progress.update('1/12');
    progress.update('2/12');
    progress.done('12 files processed');
    const first = 'Processing files... 1/12';
    const second = 'Processing files... 2/12';
    expect(write.mock.calls.map((c) => c[0])).toEqual([
      first,
      '\r' + ' '.repeat(first.length) + '\r',
      second,
      '\r' + ' '.repeat(second.length) + '\r'
    ]);
    expect(log).toHaveBeenCalledWith('✓ 12 files processed');
  });

  it('done() without an update or message writes nothing', () => {
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    createProgress('Idle').done();
    expect(write).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });
});

describe('printCLIReference', () => {
  it('prints the command table once on stdout', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    printCLIReference();
    expect(log).toHaveBeenCalledTimes(1);
    const text = log.mock.calls[0][0];
    expect(text).toContain('sbb-getbbox');
    expect(text).toContain('NAMING CONVENTION:');
    expect(text).toContain('Documentation: https://github.com/Emasoft/SVG-BBOX');
  });
});
