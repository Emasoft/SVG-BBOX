/**
 * sbb-svg2png --scale range (TRDD-K315E61S): the help documents --scale <1-32>,
 * so a value outside 1..32 or not a number is rejected before any browser starts.
 *
 * WHY: parseFloat() result went straight to the renderer, so --scale 0, 100 or
 * abc produced an empty, huge or NaN-sized render instead of an error.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(ROOT, 'sbb-svg2png.cjs');

describe('sbb-svg2png --scale range', () => {
  let dir = '';

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(ROOT, 'tests', '.tmp-svg2png-scale-'));
    fs.writeFileSync(
      path.join(dir, 'a.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10" width="10" height="10"><rect width="10" height="10"/></svg>'
    );
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it.each([['0'], ['0.5'], ['33'], ['100'], ['-2'], ['abc'], ['Infinity'], ['4x'], ['1,5']])(
    'rejects --scale %s with exit 1 and writes no output',
    (value) => {
      const result = spawnSync(process.execPath, [CLI, 'a.svg', 'out.png', '--scale', value], {
        cwd: dir,
        encoding: 'utf8',
        timeout: 60000
      });
      expect(result.stderr).toContain('--scale must be a number from 1 to 32');
      expect(result.status).toBe(1);
      expect(fs.existsSync(path.join(dir, 'out.png'))).toBe(false);
    }
  );
});
