/**
 * @file Integration test: viewBox / bbox rounding must never clip the drawing (TRDD-HYW6HHP5)
 * @description The 0.5-grid rounding of sbb-fix-viewbox and sbb-getbbox used to round
 * x,y down and width,height up INDEPENDENTLY, so the right/bottom edge (x + width)
 * could land short of the drawing (e.g. x 10.4 -> 10, width 50.4 -> 50.5, right 60.5
 * < 60.8). These tests pin the edge-based rounding and the --force stability rule:
 *   (i)   sbb-fix-viewbox --force covers the rect, each edge within 0.6 of it
 *   (ii)  sbb-getbbox covers the rect (whole content and by id), each edge within 0.6
 *   (iii) repeated --force runs on their own output stop changing (run 2 == run 3)
 *   (iv)  an old viewBox on the 0.5 grid at most 0.5 outside the fresh box is kept;
 *         one farther out is tightened
 *   (v)   repeated runs also settle on an asset whose edge sits on a grid line
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFile } from 'child_process';
import { promisify } from 'util';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { JSDOM } from 'jsdom';
import { CLI_TIMEOUT_MS } from '../../config/timeouts.js';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../..');

// Same budget as tests/integration/sbb-fix-viewbox.test.js (browser-pool queueing under load).
const CLI_EXEC_TIMEOUT = CLI_TIMEOUT_MS * 4;

// The rect every case measures: left 10.4, top 20.4, right 60.8, bottom 50.8.
const RECT = { left: 10.4, top: 20.4, right: 60.8, bottom: 50.8 };
// Max distance of a rounded edge from the drawing: 0.5 grid step + antialias margin.
const EDGE_TOLERANCE = 0.6;

/**
 * Build the fixture SVG with the given root viewBox.
 * @param {string} viewBox
 */
function fixtureSvg(viewBox) {
  return `<svg viewBox="${viewBox}" xmlns="http://www.w3.org/2000/svg">
  <rect id="r" x="10.4" y="20.4" width="50.4" height="30.4" fill="black"/>
</svg>`;
}

/**
 * Read the root <svg> viewBox attribute of a file.
 * @param {string} svgPath
 */
async function readViewBox(svgPath) {
  const content = await fs.readFile(svgPath, 'utf8');
  const dom = new JSDOM(content, { contentType: 'image/svg+xml' });
  return dom.window.document.documentElement.getAttribute('viewBox');
}

/**
 * Convert a box {x,y,width,height} to its edges.
 * @param {{x:number,y:number,width:number,height:number}} box
 */
function edgesOf(box) {
  return { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height };
}

/**
 * Parse a viewBox string to edges.
 * @param {string} viewBox
 */
function viewBoxEdges(viewBox) {
  const [x, y, width, height] = viewBox
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  return edgesOf({ x, y, width, height });
}

/**
 * Assert the edges cover RECT and stay within EDGE_TOLERANCE of it.
 * @param {{left:number,top:number,right:number,bottom:number}} e
 */
function expectCoversRect(e) {
  expect(e.left).toBeLessThanOrEqual(RECT.left);
  expect(e.top).toBeLessThanOrEqual(RECT.top);
  expect(e.right).toBeGreaterThanOrEqual(RECT.right);
  expect(e.bottom).toBeGreaterThanOrEqual(RECT.bottom);
  expect(RECT.left - e.left).toBeLessThanOrEqual(EDGE_TOLERANCE);
  expect(RECT.top - e.top).toBeLessThanOrEqual(EDGE_TOLERANCE);
  expect(e.right - RECT.right).toBeLessThanOrEqual(EDGE_TOLERANCE);
  expect(e.bottom - RECT.bottom).toBeLessThanOrEqual(EDGE_TOLERANCE);
}

/**
 * Run sbb-fix-viewbox --force from input to output and return the output viewBox.
 * @param {string} inputPath
 * @param {string} outputPath
 */
async function forceFix(inputPath, outputPath) {
  await execFileAsync('node', ['sbb-fix-viewbox.cjs', inputPath, outputPath, '--force'], {
    cwd: projectRoot,
    timeout: CLI_EXEC_TIMEOUT
  });
  return readViewBox(outputPath);
}

describe('viewBox rounding coverage (TRDD-HYW6HHP5)', () => {
  let tempDir;

  beforeEach(async () => {
    tempDir = path.join(projectRoot, `temp_viewbox_rounding_coverage_${Date.now()}`);
    await fs.mkdir(tempDir, { recursive: true });
  });

  afterEach(async () => {
    if (tempDir) {
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  });

  it('(i) sbb-fix-viewbox --force writes a viewBox that covers the drawing', async () => {
    const inputPath = path.join(tempDir, 'rect.svg');
    await fs.writeFile(inputPath, fixtureSvg('0 0 100 100'), 'utf8');

    const viewBox = await forceFix(inputPath, path.join(tempDir, 'rect_out.svg'));
    expect(viewBox).toBeTruthy();
    expectCoversRect(viewBoxEdges(viewBox));
  });

  it('(ii) sbb-getbbox covers the drawing, whole content and by id', async () => {
    const svgPath = path.join(tempDir, 'rect.svg');
    await fs.writeFile(svgPath, fixtureSvg('0 0 100 100'), 'utf8');

    // Whole content: no ids (an id argument skips the WHOLE CONTENT branch).
    const whole = await execFileAsync('node', ['sbb-getbbox.cjs', svgPath, '--json', '-'], {
      cwd: projectRoot,
      timeout: CLI_EXEC_TIMEOUT
    });
    const wholeBox = JSON.parse(whole.stdout)[svgPath]['WHOLE CONTENT'];
    expect(wholeBox).toHaveProperty('width');
    expectCoversRect(edgesOf(wholeBox));

    const byId = await execFileAsync('node', ['sbb-getbbox.cjs', svgPath, 'r', '--json', '-'], {
      cwd: projectRoot,
      timeout: CLI_EXEC_TIMEOUT
    });
    const idBox = JSON.parse(byId.stdout)[svgPath]['r'];
    expect(idBox).toHaveProperty('width');
    expectCoversRect(edgesOf(idBox));
  });

  it('(iii) repeated --force runs on their own output stop changing', async () => {
    const in1 = path.join(tempDir, 'rect.svg');
    const out1 = path.join(tempDir, 'run1.svg');
    const out2 = path.join(tempDir, 'run2.svg');
    const out3 = path.join(tempDir, 'run3.svg');
    await fs.writeFile(in1, fixtureSvg('0 0 100 100'), 'utf8');

    await forceFix(in1, out1);
    const vb2 = await forceFix(out1, out2);
    const vb3 = await forceFix(out2, out3);
    expect(vb2).toBeTruthy();
    expect(vb3).toBe(vb2);
  });

  it('(iv) --force keeps an old grid viewBox at most 0.5 outside, tightens one farther out', async () => {
    const keepIn = path.join(tempDir, 'keep.svg');
    await fs.writeFile(keepIn, fixtureSvg('9.5 19.5 52 32'), 'utf8');
    const kept = await forceFix(keepIn, path.join(tempDir, 'keep_out.svg'));
    expect(kept).toBe('9.5 19.5 52 32');

    const tightenIn = path.join(tempDir, 'tighten.svg');
    await fs.writeFile(tightenIn, fixtureSvg('9 19 53 33'), 'utf8');
    const tightened = await forceFix(tightenIn, path.join(tempDir, 'tighten_out.svg'));
    expect(tightened).toBe('10 20 51 31');
  });

  it('(v) repeated --force runs settle on a drawing whose edge sits on a grid line', async () => {
    // WHY this asset: its top edge measures within a few thousandths of 0 and crosses it when
    // the viewBox changes. Plain outward rounding, without the keep-old-edge rule, gave a
    // different box on runs 2 and 3 here.
    const asset = path.join(
      projectRoot,
      'assets/alignment_table_svg_preserveAspectRatio_attribute_diagram.svg'
    );
    const in1 = path.join(tempDir, 'table.svg');
    const out1 = path.join(tempDir, 'table_run1.svg');
    const out2 = path.join(tempDir, 'table_run2.svg');
    const out3 = path.join(tempDir, 'table_run3.svg');
    await fs.copyFile(asset, in1);

    await forceFix(in1, out1);
    const vb2 = await forceFix(out1, out2);
    const vb3 = await forceFix(out2, out3);
    expect(vb2).toBeTruthy();
    expect(vb3).toBe(vb2);
  });
});
