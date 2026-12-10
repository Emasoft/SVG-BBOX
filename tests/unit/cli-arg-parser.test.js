/**
 * Value-flag parsing in lib/cli-utils.cjs (TRDD-PWF4BUK9).
 *
 * WHY: a flag that needs a value used to take the NEXT FLAG as its value
 * (`--out-diff --headless` made "--headless" the output path), so the second
 * flag was silently lost. A value-taking flag followed by another flag must
 * fail with "Missing value for flag: X"; negative numbers and a lone "-" are
 * still values.
 */

import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createArgParser, createModeArgParser } = require('../../lib/cli-utils.cjs');

const argv = (/** @type {string[]} */ ...args) => ['node', 'tool', ...args];

describe('createModeArgParser value flags', () => {
  const parse = createModeArgParser({
    name: 'tool',
    description: 'test tool',
    defaultMode: 'main',
    globalFlags: [
      { name: 'out', alias: 'o', type: 'string', description: 'output' },
      { name: 'margin', alias: 'm', type: 'number', description: 'margin' },
      { name: 'verbose', alias: 'V', type: 'boolean', description: 'verbose' }
    ],
    modes: {
      main: { description: 'main', positional: [{ name: 'input', required: false }] },
      extract: { description: 'extract', positional: [{ name: 'input', required: false }] }
    },
    modeFlags: {
      '--extract': { mode: 'extract', consumesValue: true, valueTarget: 'extractId' }
    }
  });

  it.each([
    [['--out', '--verbose'], 'Missing value for flag: --out'],
    [['-o', '-V'], 'Missing value for flag: -o'],
    [['--margin', '--verbose'], 'Missing value for flag: --margin'],
    [['--out', '--margin', '3'], 'Missing value for flag: --out']
  ])('rejects %j: the next token is a flag', (args, message) => {
    expect(() => parse(argv(...args))).toThrow(message);
  });

  it('rejects a value-taking mode flag followed by another flag', () => {
    expect(() => parse(argv('--extract', '--verbose'))).toThrow(
      'Missing value for mode flag: --extract'
    );
  });

  it.each([
    ['-5', -5],
    ['-.5', -0.5],
    ['-1e3', -1000],
    ['-2.5', -2.5]
  ])('accepts the negative number %s as a value', (value, expected) => {
    expect(parse(argv('--margin', value)).flags.margin).toBe(expected);
  });

  it('accepts a lone "-" as a value', () => {
    expect(parse(argv('--out', '-')).flags.out).toBe('-');
  });

  it('accepts a negative number as a string value', () => {
    expect(parse(argv('--out', '-7')).flags.out).toBe('-7');
  });

  it('accepts a dash-leading value through --flag=value', () => {
    expect(parse(argv('--out=-weird.png')).flags.out).toBe('-weird.png');
  });

  it('still takes an ordinary value and the flags after it', () => {
    const result = parse(argv('in.svg', '--out', 'diff.png', '--verbose'));
    expect(result.flags.out).toBe('diff.png');
    expect(result.flags.verbose).toBe(true);
    expect(result.positional).toEqual(['in.svg']);
  });
});

describe('createArgParser value flags', () => {
  const parse = createArgParser({
    name: 'tool',
    description: 'test tool',
    usage: 'tool [options] [input]',
    flags: [
      { name: 'out', alias: 'o', type: 'string', description: 'output' },
      { name: 'margin', alias: 'm', type: 'number', description: 'margin' },
      { name: 'verbose', alias: 'V', type: 'boolean', description: 'verbose' }
    ],
    minPositional: 0,
    maxPositional: 1
  });

  it.each([
    [['--out', '--verbose'], 'Missing value for flag: --out'],
    [['-o', '-V'], 'Missing value for flag: -o'],
    [['--margin', '--verbose'], 'Missing value for flag: --margin']
  ])('rejects %j: the next token is a flag', (args, message) => {
    expect(() => parse(argv(...args))).toThrow(message);
  });

  it.each([
    ['-5', -5],
    ['-.5', -0.5],
    ['-1e3', -1000]
  ])('accepts the negative number %s as a value', (value, expected) => {
    expect(parse(argv('--margin', value)).flags.margin).toBe(expected);
  });

  it('accepts a lone "-" as a value', () => {
    expect(parse(argv('--out', '-')).flags.out).toBe('-');
  });
});
