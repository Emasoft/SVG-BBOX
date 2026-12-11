/**
 * sbb-extract --fbf-frame takes ONE positive integer (TRDD-HYW6HHP5).
 *
 * WHY: the flag was declared as a number, so its value went through parseFloat:
 * "7,23" pinned frame 7, "1-30" frame 1 and "2abc" frame 2 without a word.
 * Every bad value now stops the tool in the argument parser, before any browser
 * starts, with exit 1 and a message that names the value; a valid frame works.
 */

import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLI_TIMEOUT_MS } from '../../config/timeouts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(ROOT, 'sbb-extract.cjs');
const FBF = path.join(ROOT, 'tests', 'fixtures', 'fbf-three-frames.fbf.svg');

/** @param {string[]} args */
const run = (args) =>
  spawnSync(process.execPath, [CLI, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    env: { ...process.env, SVG_BBOX_NO_OPEN: '1' },
    timeout: CLI_TIMEOUT_MS * 4
  });

describe('sbb-extract --fbf-frame', () => {
  it.each(['7,23', '1-30', '2abc', '1.5', '0'])('rejects %s and names it', (value) => {
    const result = run([FBF, '--list', '--json', '--fbf-frame', value]);
    expect(result.stderr).toContain('--fbf-frame ');
    expect(result.stderr).toContain(`"${value}"`);
    expect(result.status).toBe(1);
  });

  it(
    'pins a valid frame',
    () => {
      const result = run([FBF, '--list', '--json', '--fbf-frame', '2']);
      expect({ status: result.status, stderr: result.stderr }).toMatchObject({ status: 0 });
      const json = JSON.parse(result.stdout.match(/\{[\s\S]*\}/)?.[0] ?? 'null');
      expect(Array.isArray(json?.objects)).toBe(true);
    },
    CLI_TIMEOUT_MS * 5
  );
});
