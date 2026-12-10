/**
 * Inkscape-running gate for the Inkscape integration tests.
 *
 * WHY: on machines with 10 000+ installed fonts a cold Inkscape start takes
 * minutes (it loads every font before it becomes responsive), so the tests
 * that launch Inkscape run ONLY when an Inkscape process is already running
 * (owner order, 2026-12-10). Otherwise they are skipped.
 *
 * This module NEVER executes Inkscape, not even `inkscape --version`: it only
 * reads the process table (`ps` on macOS/Linux, `tasklist` on Windows).
 */

import { execFileSync } from 'child_process';

/**
 * Decide from a process listing whether a real Inkscape process is present.
 * Pure: no I/O.
 *
 * WHY exact basename match: `ps -o comm=` prints the full executable path on
 * macOS (/Applications/Inkscape.app/Contents/MacOS/inkscape) and the bare name
 * on Linux. Matching the basename exactly keeps sbb-inkscape-* CLIs and other
 * look-alike names from opening the gate. Lines are never split on whitespace
 * because an executable path may contain spaces.
 *
 * @param {unknown} listing - Raw output of `ps -A -o comm=` (POSIX) or
 *   `tasklist /FO CSV /NH` (win32)
 * @param {string} platform - A process.platform value
 * @returns {boolean} True when an Inkscape process is listed
 */
export function hasInkscapeProcess(listing, platform) {
  if (typeof listing !== 'string' || listing.length === 0) {
    return false;
  }
  const lines = listing.split(/\r?\n/);
  if (platform === 'win32') {
    return lines.some((line) => {
      // tasklist CSV: the first quoted field is the image name.
      const match = /^\s*"([^"]*)"/.exec(line);
      return match !== null && match[1] !== undefined && match[1].toLowerCase() === 'inkscape.exe';
    });
  }
  return lines.some((line) => {
    const name = line.trim();
    if (name.length === 0) {
      return false;
    }
    const base = name.slice(name.lastIndexOf('/') + 1);
    return base.toLowerCase() === 'inkscape';
  });
}

/**
 * Report whether an Inkscape process is running right now.
 * Synchronous on purpose: describe.skipIf / it.skipIf read the value at
 * collection time, before any beforeAll runs.
 * Any error (no ps/tasklist, permission, timeout) means false.
 *
 * @returns {boolean} True when an Inkscape process is already running
 */
export function isInkscapeRunning() {
  try {
    const listing =
      process.platform === 'win32'
        ? execFileSync('tasklist', ['/FO', 'CSV', '/NH'], {
            encoding: 'utf8',
            timeout: 10000,
            windowsHide: true
          })
        : execFileSync('ps', ['-A', '-o', 'comm='], { encoding: 'utf8', timeout: 10000 });
    return hasInkscapeProcess(listing, process.platform);
  } catch {
    return false;
  }
}
