/**
 * @file Regression tests for issue #12 (TRDD-NVV8R1VE): sbb-svg2png --jpg with a .jpg/.jpeg output path.
 * @description Before the fix the PNG screenshot was written to the .jpg path itself, so sharp
 *   read and wrote the same file ("Cannot use same file for input and output") and the .jpg kept
 *   PNG bytes; --delete-png-after would then delete the JPEG. These tests assert:
 *   - the output holds real JPEG data (magic bytes FF D8 FF), also for an uppercase extension
 *   - an existing output file is replaced by the JPEG
 *   - no pre-existing user file that looks like an intermediate PNG is modified
 *   - no intermediate PNG is left behind, and --delete-png-after never deletes the JPEG
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { CLI_TIMEOUT_MS } from '../../config/timeouts.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../..');

// Same budget as tests/integration/sbb-svg2png.test.js (CLI subprocess + shared Chromium).
const CLI_EXEC_TIMEOUT = CLI_TIMEOUT_MS * 4;

const SVG_CONTENT = `<svg viewBox="0 0 100 50" xmlns="http://www.w3.org/2000/svg">
  <rect x="10" y="10" width="80" height="30" fill="green"/>
</svg>`;

/**
 * True when the file starts with the JPEG SOI marker plus the next marker prefix (FF D8 FF).
 * @param {string} filePath
 */
async function hasJpegMagic(filePath) {
  const buf = await fs.readFile(filePath);
  return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

describe('sbb-svg2png --jpg with a .jpg/.jpeg output path (issue #12)', () => {
  /** @type {string} */
  let tempDir;

  beforeEach(async () => {
    const suffix = `${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    tempDir = path.join(projectRoot, `temp_sbb_svg2png_jpgout_test_${suffix}`);
    await fs.mkdir(tempDir, { recursive: true });
  });

  afterEach(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  /**
   * Render svg to outName with extra args; sentinel files are pre-created and must survive intact.
   * @param {string} outName
   * @param {string[]} extraArgs
   * @param {{ preexistingOutput?: boolean }} [options]
   */
  async function renderAndCheck(outName, extraArgs, options = {}) {
    const svgPath = path.join(tempDir, 'in.svg');
    const outPath = path.join(tempDir, outName);
    await fs.writeFile(svgPath, SVG_CONTENT, 'utf8');

    // Sentinels named like the obvious intermediate PNG choices: the fix must not touch them.
    const stem = outName.slice(0, -path.extname(outName).length);
    const sentinels = {
      [`${stem}.png`]: 'USER FILE: sibling png, must not be overwritten',
      [`${outName}.png`]: 'USER FILE: output.png, must not be overwritten'
    };
    for (const [name, content] of Object.entries(sentinels)) {
      await fs.writeFile(path.join(tempDir, name), content, 'utf8');
    }
    if (options.preexistingOutput) {
      await fs.writeFile(outPath, 'OLD OUTPUT, should be replaced by the JPEG', 'utf8');
    }

    const { stdout, stderr } = await execFileAsync(
      'node',
      ['sbb-svg2png.cjs', svgPath, outPath, '--jpg', ...extraArgs],
      { cwd: projectRoot, timeout: CLI_EXEC_TIMEOUT }
    );

    // The output itself is a real JPEG (and was not deleted by --delete-png-after).
    expect(await hasJpegMagic(outPath)).toBe(true);

    // Every sentinel is byte-identical.
    for (const [name, content] of Object.entries(sentinels)) {
      expect(await fs.readFile(path.join(tempDir, name), 'utf8')).toBe(content);
    }

    // No intermediate PNG left behind: only the input, the output and the sentinels remain.
    const listing = (await fs.readdir(tempDir)).sort();
    expect(listing).toEqual(['in.svg', outName, ...Object.keys(sentinels)].sort());

    // The temporary PNG path is an implementation detail and must not be reported.
    expect(`${stdout}\n${stderr}`).not.toMatch(/sbb-svg2png-tmp/);
  }

  it('writes JPEG data to a .jpg output', async () => {
    await expect(renderAndCheck('out.jpg', [])).resolves.toBeUndefined();
  });

  it('writes JPEG data to an uppercase .JPG output with --delete-png-after', async () => {
    await expect(renderAndCheck('OUT.JPG', ['--delete-png-after'])).resolves.toBeUndefined();
  });

  it('replaces an existing .jpeg output with JPEG data', async () => {
    await expect(
      renderAndCheck('out.jpeg', [], { preexistingOutput: true })
    ).resolves.toBeUndefined();
  });
  it('keeps the .png output workflow: sibling .jpg created, PNG deleted only on request', async () => {
    const svgPath = path.join(tempDir, 'in.svg');
    const pngPath = path.join(tempDir, 'out.png');
    const jpgPath = path.join(tempDir, 'out.jpg');
    await fs.writeFile(svgPath, SVG_CONTENT, 'utf8');

    await execFileAsync(
      'node',
      ['sbb-svg2png.cjs', svgPath, pngPath, '--jpg', '--delete-png-after'],
      { cwd: projectRoot, timeout: CLI_EXEC_TIMEOUT }
    );

    expect(await hasJpegMagic(jpgPath)).toBe(true);
    await expect(fs.stat(pngPath)).rejects.toThrow();
    expect((await fs.readdir(tempDir)).sort()).toEqual(['in.svg', 'out.jpg']);
  });

  it('never overwrites an existing file that has the temporary PNG name', async () => {
    // The temporary PNG name is random, so a collision is forced: a --require preload makes the
    // first crypto.randomBytes(6) return ab*6 and, before the CLI runs, creates a user file with
    // exactly that first temporary name (it embeds the child pid, known only inside the child).
    // The CLI must skip that name (exclusive create, EEXIST retry) and leave the file intact.
    const svgPath = path.join(tempDir, 'in.svg');
    const outPath = path.join(tempDir, 'out.jpg');
    const stubPath = path.join(tempDir, 'stub-random.cjs');
    const collideContent = 'USER FILE: has the first temporary PNG name';
    await fs.writeFile(svgPath, SVG_CONTENT, 'utf8');
    await fs.writeFile(
      stubPath,
      [
        'const crypto = require("crypto");',
        'const fs = require("fs");',
        'const path = require("path");',
        'const dir = process.env.SBB_TEST_COLLIDE_DIR;',
        'const original = crypto.randomBytes;',
        'let stubbed = false;',
        'crypto.randomBytes = function (size, ...rest) {',
        '  if (!stubbed && size === 6 && rest.length === 0) {',
        '    stubbed = true;',
        '    fs.writeFileSync(path.join(dir, "stub-hit.txt"), "hit");',
        '    return Buffer.alloc(6, 0xab);',
        '  }',
        '  return original.call(this, size, ...rest);',
        '};',
        'const name = "out.sbb-svg2png-tmp-" + process.pid + "-abababababab.png";',
        'fs.writeFileSync(path.join(dir, name), process.env.SBB_TEST_COLLIDE_CONTENT);'
      ].join('\n'),
      'utf8'
    );

    await execFileAsync(
      'node',
      ['--require', stubPath, 'sbb-svg2png.cjs', svgPath, outPath, '--jpg'],
      {
        cwd: projectRoot,
        timeout: CLI_EXEC_TIMEOUT,
        env: {
          ...process.env,
          SBB_TEST_COLLIDE_DIR: tempDir,
          SBB_TEST_COLLIDE_CONTENT: collideContent
        }
      }
    );

    expect(await hasJpegMagic(outPath)).toBe(true);
    const listing = (await fs.readdir(tempDir)).sort();
    // The stub really fired, so the first temporary name really collided.
    expect(listing).toContain('stub-hit.txt');
    const collided = listing.filter((name) =>
      /^out\.sbb-svg2png-tmp-\d+-abababababab\.png$/.test(name)
    );
    expect(collided).toHaveLength(1);
    expect(await fs.readFile(path.join(tempDir, collided[0] ?? ''), 'utf8')).toBe(collideContent);
    // Nothing else left behind: the real temporary PNG was removed.
    expect(listing).toEqual(
      ['in.svg', 'out.jpg', 'stub-random.cjs', 'stub-hit.txt', ...collided].sort()
    );
  });
});
