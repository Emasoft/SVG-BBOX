/**
 * sbb-getbbox --fbf-frame takes ONE positive integer (TRDD-HYW6HHP5).
 *
 * WHY: the flag was declared as a number and sbb-getbbox's parser
 * (createArgParser) never calls a flag's validator, so its value went through
 * parseFloat alone: "7,23" pinned frame 7, "1-30" frame 1, "2abc" frame 2, and
 * "0" passed the parser and was then dropped by `|| null`, so nothing was pinned,
 * all without a word. Every bad value now stops the tool before any file is read
 * or any browser starts, with a non-zero exit and a message that names the value;
 * a valid frame works.
 */

import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLI_TIMEOUT_MS } from '../../config/timeouts.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(ROOT, 'sbb-getbbox.cjs');
const FBF = path.join(ROOT, 'tests', 'fixtures', 'fbf-three-frames.fbf.svg');

/**
 * @param {string[]} args
 * @param {string} [cwd]
 */
const run = (args, cwd = ROOT) =>
  spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, SVG_BBOX_NO_OPEN: '1' },
    timeout: CLI_TIMEOUT_MS * 4
  });

describe('sbb-getbbox --fbf-frame', () => {
  it.each(['7,23', '1-30', '2abc', '1.5', '0'])('rejects %s and names it', (value) => {
    // WHY --json -: results go to stdout, so no auto-named JSON file is written.
    const result = run([FBF, '--fbf-frame', value, '--json', '-']);
    expect(result.stderr).toContain('--fbf-frame ');
    expect(result.stderr).toContain(`"${value}"`);
    expect(result.status).not.toBe(0);
    expect(result.status).not.toBeNull();
  });

  // WHY its own fixture: the frames of fbf-three-frames.fbf.svg all fill the
  // viewBox, so their bboxes are identical and a run that pinned nothing would
  // pass. Here each frame is a rect of a different size, so the bbox names the frame.
  it(
    'pins a valid frame',
    () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbb-getbbox-fbf-'));
      try {
        fs.writeFileSync(
          path.join(dir, 'sizes.fbf.svg'),
          '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100" width="100" height="100">' +
            '<use id="PROSKENION" xlink:href="#FRAME00001"><animate attributeName="xlink:href" values="#FRAME00001;#FRAME00002" dur="2s" calcMode="discrete" repeatCount="indefinite"/></use>' +
            '<defs><g id="FRAME00001"><rect x="10" y="10" width="20" height="20" fill="red"/></g>' +
            '<g id="FRAME00002"><rect x="40" y="40" width="50" height="50" fill="blue"/></g></defs></svg>'
        );
        /** @param {string} frame */
        const widthOf = (frame) => {
          const result = run(['sizes.fbf.svg', '--fbf-frame', frame, '--json', '-'], dir);
          expect({ status: result.status, stderr: result.stderr }).toMatchObject({ status: 0 });
          const json = JSON.parse(result.stdout.match(/\{[\s\S]*\}/)?.[0] ?? 'null');
          const entry = /** @type {Record<string, any>} */ (Object.values(json)[0]);
          return Math.round(entry['WHOLE CONTENT'].width);
        };
        expect([widthOf('1'), widthOf('2')]).toEqual([20, 50]);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    },
    CLI_TIMEOUT_MS * 9
  );
});
