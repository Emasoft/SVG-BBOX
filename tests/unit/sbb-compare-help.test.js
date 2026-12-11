/**
 * Unit test for the sbb-compare --help text (issue #8).
 *
 * WHY: the --batch help said the two paths of a pair are separated by a pipe
 * character, but readBatchFile() splits each line on a TAB. The EXIT CODES
 * block must list what the CLI returns: 0 = identical, 1 = differ, 2 = every
 * error (TRDD-D4UTV1G9); with --batch, 2 also means at least one pair failed,
 * after every pair was processed (TRDD-HYW6HHP5).
 *
 * --help prints and exits before any browser launches.
 */

import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Help text with ANSI codes removed and every whitespace run collapsed. */
function helpText() {
  const out = execFileSync(process.execPath, [path.join(ROOT, 'sbb-compare.cjs'), '--help'], {
    encoding: 'utf8',
    env: { ...process.env, NO_COLOR: '1' }
  });
  // eslint-disable-next-line no-control-regex
  return out.replace(/\x1b\[[0-9;]*m/g, '');
}

describe('sbb-compare --help', () => {
  const raw = helpText();
  const flat = raw.replace(/\s+/g, ' ');

  it('says --batch pairs are separated by a tab, not a pipe', () => {
    expect(flat).toContain('the two paths separated by a single tab character');
    expect(flat).not.toMatch(/pipe character/);
  });

  it('lists only the exit codes the CLI really returns', () => {
    const block = raw.split(/EXIT CODES/)[1]?.split(/\n\s*\n[A-Z]/)[0] ?? '';
    const codes = [...block.matchAll(/^\s+(\d+)\s/gm)].map((m) => m[1]);
    expect(codes).toEqual(['0', '1', '2']);
    const flatBlock = block.replace(/\s+/g, ' ');
    expect(flatBlock).toContain('identical');
    expect(flatBlock).toContain('differ');
    expect(flatBlock).toContain('error');
  });
});
