/**
 * Unit tests for tests/helpers/inkscape-running.js
 *
 * WHY: the Inkscape integration tests are gated on an ALREADY RUNNING Inkscape
 * process (a cold Inkscape start takes minutes on machines with 10 000+ fonts).
 * The gate must match only the real Inkscape binary, never an sbb-inkscape-*
 * CLI or a path that merely contains the word.
 */

import { describe, it, expect } from 'vitest';
import { hasInkscapeProcess } from '../helpers/inkscape-running.js';

describe('hasInkscapeProcess', () => {
  it('matches the macOS app bundle binary path', () => {
    const listing = '/sbin/launchd\n/Applications/Inkscape.app/Contents/MacOS/inkscape\n/bin/zsh\n';
    expect(hasInkscapeProcess(listing, 'darwin')).toBe(true);
  });

  it('matches a bare Linux process name, case-insensitively', () => {
    expect(hasInkscapeProcess('systemd\nInkscape\nbash', 'linux')).toBe(true);
  });

  it('does not match the sbb-inkscape-* CLIs or look-alike names', () => {
    const listing = [
      'node',
      '/usr/local/bin/sbb-inkscape-svg2png',
      'inkscape-helper',
      '/Applications/Inkscape.app/Contents/MacOS/python3',
      '/opt/inkscape/bin/other'
    ].join('\n');
    expect(hasInkscapeProcess(listing, 'darwin')).toBe(false);
  });

  it('matches inkscape.exe in Windows tasklist CSV output', () => {
    const listing =
      '"System","4","Services","0","148 K"\r\n"inkscape.exe","9120","Console","1","80,000 K"\r\n';
    expect(hasInkscapeProcess(listing, 'win32')).toBe(true);
  });

  it('does not match on Windows when only other processes run', () => {
    const listing =
      '"System","4","Services","0","148 K"\r\n"node.exe","77","Console","1","9 K"\r\n';
    expect(hasInkscapeProcess(listing, 'win32')).toBe(false);
  });

  it('returns false for empty or non-string input', () => {
    expect(hasInkscapeProcess('', 'darwin')).toBe(false);
    expect(hasInkscapeProcess(undefined, 'linux')).toBe(false);
  });
});
