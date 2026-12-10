/**
 * UMD regression tests for GitHub issues #9 and #7, run in a real browser.
 *
 * #9: the FBF frame pinning copy inlined in SvgVisualBBox.js (`_fbfSetHref`)
 * rewrote custom `*-href` attributes such as `data-href`, because `\bhref`
 * also matches after a hyphen. lib/fbf.cjs has the same code and is covered
 * by tests/unit/fbf.test.js; this file covers the hand-maintained UMD copy.
 *
 * #7: setViewBoxOnObjects() divided a px margin by a zero rendered width and
 * wrote `Infinity` into the viewBox, and silently used a margin of 0 for
 * unsupported units (em, mm, pt, ...). It must now throw a descriptive error
 * and leave the SVG untouched.
 *
 * WHY its own browser: the browser is launched here with executablePath taken
 * from lib/ensure-browser.cjs findBrowser() (TRDD-60I023AM), so the test runs
 * on a machine that has a system Chromium-family browser but no
 * Puppeteer-downloaded Chrome, with no environment variable set.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'fs';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import puppeteer from 'puppeteer';

const require = createRequire(import.meta.url);
const { findBrowser } = require('../../lib/ensure-browser.cjs');
const { reapBrowserGroupOnExit } = require('../../lib/puppeteer-utils.cjs');
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const UMD_SOURCE = path.join(REPO_ROOT, 'SvgVisualBBox.js');
const LIB_FBF = path.join(REPO_ROOT, 'lib/fbf.cjs');
const FBF_FIXTURE = path.join(REPO_ROOT, 'tests/fixtures/fbf-three-frames.fbf.svg');

/** @type {import('puppeteer').Browser | null} */
let browser = null;

beforeAll(async () => {
  const detected = findBrowser();
  browser = await puppeteer.launch({
    headless: true,
    executablePath: detected ? detected.path : undefined,
    args: ['--no-sandbox', '--disable-setuid-sandbox']
  });
  reapBrowserGroupOnExit(browser.process()); // TRDD-NMBE4SZ7
}, 60000);

afterAll(async () => {
  if (browser) await browser.close();
  browser = null;
});

/**
 * Open a page holding `bodyHtml` with the UMD library loaded.
 * @param {string} bodyHtml
 * @returns {Promise<import('puppeteer').Page>}
 */
async function openPage(bodyHtml) {
  if (!browser) throw new Error('browser must be launched');
  const page = await browser.newPage();
  await page.setViewport({ width: 800, height: 600 });
  await page.setContent(
    `<!DOCTYPE html><html><head><style>html,body{margin:0;padding:0}</style></head><body>${bodyHtml}</body></html>`
  );
  await page.addScriptTag({ path: UMD_SOURCE });
  return page;
}

describe('Issue #9 - UMD FBF pinning keeps custom *-href attributes', () => {
  it('extractFbfFrame preserves data-href and my-href and matches lib/fbf.cjs', async () => {
    /** The UMD copy must rewrite only xlink:href, never data-href or my-href. */
    const fixture = fs.readFileSync(FBF_FIXTURE, 'utf8');
    const original = '<use id="PROSKENION" xlink:href="#FRAME00001"';
    expect(fixture).toContain(original);
    const markup = fixture.replace(
      original,
      '<use id="PROSKENION" data-href="#before" xlink:href="#FRAME00001" my-href="#after"'
    );
    const page = await openPage('');
    try {
      const fromUmd = await page.evaluate((svg) => {
        const lib = /** @type {any} */ (window).SvgVisualBBox;
        return lib.extractFbfFrame(svg, 2);
      }, markup);
      expect(fromUmd.svg).toContain(
        '<use id="PROSKENION" data-href="#before" xlink:href="#FRAME00002" my-href="#after"'
      );
      const fromLib = require(LIB_FBF).extractFbfFrame(markup, 2);
      expect(fromUmd.svg).toBe(fromLib.svg);
    } finally {
      await page.close();
    }
  }, 60000);

  it('extractFbfFrame ignores data-id decoys for PROSKENION and FRAME ids', async () => {
    /** `\bid` also matched data-id, so a decoy could be pinned or counted as a frame. */
    const fixture = fs.readFileSync(FBF_FIXTURE, 'utf8');
    const anchor = '<g id="ANIMATED_GROUP">';
    expect(fixture).toContain(anchor);
    const decoy = '<use data-id="PROSKENION" xlink:href="#FRAME00001"/><g data-id="FRAME00009"/>';
    const markup = fixture.replace(anchor, anchor + decoy);
    const page = await openPage('');
    try {
      const fromUmd = await page.evaluate((svg) => {
        const lib = /** @type {any} */ (window).SvgVisualBBox;
        return lib.extractFbfFrame(svg, 2);
      }, markup);
      expect(fromUmd.totalFrames).toBe(3);
      expect(fromUmd.svg).toContain(decoy);
      expect(fromUmd.svg).toContain('<use id="PROSKENION" xlink:href="#FRAME00002"');
      const fromLib = require(LIB_FBF).extractFbfFrame(markup, 2);
      expect(fromUmd.svg).toBe(fromLib.svg);
      expect(fromLib.totalFrames).toBe(3);
    } finally {
      await page.close();
    }
  }, 60000);

  it('extractFbfFrame replaces an href value holding the other quote character', async () => {
    /** `xlink:href="#FRAME00001'x"` must be replaced, not left beside an injected duplicate. */
    const fixture = fs.readFileSync(FBF_FIXTURE, 'utf8');
    const original = '<use id="PROSKENION" xlink:href="#FRAME00001"';
    expect(fixture).toContain(original);
    const markup = fixture.replace(original, `<use id="PROSKENION" xlink:href="#FRAME00001'x"`);
    const page = await openPage('');
    try {
      const fromUmd = await page.evaluate((svg) => {
        const lib = /** @type {any} */ (window).SvgVisualBBox;
        return lib.extractFbfFrame(svg, 2);
      }, markup);
      expect(fromUmd.svg).toContain('<use id="PROSKENION" xlink:href="#FRAME00002" overflow');
      expect(fromUmd.svg).not.toContain(`#FRAME00001'x`);
      expect(fromUmd.svg).toBe(require(LIB_FBF).extractFbfFrame(markup, 2).svg);
    } finally {
      await page.close();
    }
  }, 60000);
});

describe('Issue #7 - setViewBoxOnObjects margin validation', () => {
  /**
   * Run setViewBoxOnObjects in the page and report the outcome without
   * letting a rejection escape, so the test can check both the error text
   * and that the viewBox was left untouched.
   * @param {import('puppeteer').Page} page
   * @param {any} margin
   * @returns {Promise<{error: string | null, viewBox: string | null, newViewBox: any}>}
   */
  async function runWithMargin(page, margin) {
    return page.evaluate(async (m) => {
      const lib = /** @type {any} */ (window).SvgVisualBBox;
      const svg = document.getElementById('root');
      try {
        const result = await lib.setViewBoxOnObjects('root', 'target', { margin: m });
        return {
          error: null,
          viewBox: svg && svg.getAttribute('viewBox'),
          newViewBox: result.newViewBox
        };
      } catch (e) {
        return {
          error: String(/** @type {Error} */ (e).message),
          viewBox: svg && svg.getAttribute('viewBox'),
          newViewBox: null
        };
      }
    }, margin);
  }

  const ZERO_WIDTH_SVG =
    '<svg id="root" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" style="width:0;height:100px">' +
    '<rect id="target" x="10" y="10" width="50" height="50" fill="red"/></svg>';
  const SIZED_SVG =
    '<svg id="root" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" style="width:200px;height:200px">' +
    '<rect id="target" x="10" y="10" width="50" height="50" fill="red"/></svg>';

  it('throws a descriptive error for a px margin when the rendered width is 0', async () => {
    /** Before the fix the viewBox became "-Infinity -Infinity Infinity Infinity". */
    const page = await openPage(ZERO_WIDTH_SVG);
    try {
      const out = await runWithMargin(page, '10px');
      expect(out.viewBox).toBe('0 0 100 100');
      expect(out.error).toMatch(/cannot convert margin "10px" from px to user units/);
    } finally {
      await page.close();
    }
  }, 60000);

  it('throws for unsupported margin units instead of using a margin of 0', async () => {
    /** em, mm, pt and garbage used to fall through silently to a margin of 0. */
    const page = await openPage(SIZED_SVG);
    try {
      for (const margin of ['10em', '5mm', '2pt', 'abc', '.', '1.2.3px']) {
        const out = await runWithMargin(page, margin);
        expect(out.error).toContain(`unsupported margin "${margin}"`);
        expect({ margin, viewBox: out.viewBox }).toEqual({ margin, viewBox: '0 0 100 100' });
      }
    } finally {
      await page.close();
    }
  }, 60000);

  it('throws for a non-finite or non-number margin instead of corrupting the viewBox', async () => {
    /** margin: Infinity or an object used to reach the viewBox arithmetic unchecked. */
    const page = await openPage(SIZED_SVG);
    try {
      const outs = await page.evaluate(async () => {
        const lib = /** @type {any} */ (window).SvgVisualBBox;
        const svg = document.getElementById('root');
        const results = [];
        for (const margin of [Infinity, -Infinity, NaN, {}]) {
          let error = null;
          try {
            await lib.setViewBoxOnObjects('root', 'target', { margin });
          } catch (e) {
            error = String(/** @type {Error} */ (e).message);
          }
          results.push({
            margin: String(margin),
            error,
            viewBox: svg && svg.getAttribute('viewBox')
          });
        }
        return results;
      });
      for (const out of outs) {
        expect({ margin: out.margin, viewBox: out.viewBox }).toEqual({
          margin: out.margin,
          viewBox: '0 0 100 100'
        });
        expect(out.error).toMatch(/unsupported margin/);
      }
    } finally {
      await page.close();
    }
  }, 60000);

  it('still converts a px margin on a sized SVG (control)', async () => {
    /** 200px wide over a 100-unit viewBox: 10px is 5 user units. */
    const page = await openPage(SIZED_SVG);
    try {
      const out = await runWithMargin(page, '10px');
      expect(out.error).toBeNull();
      expect(out.newViewBox.x).toBeCloseTo(5, 0);
      expect(out.newViewBox.width).toBeCloseTo(60, 0);
      expect(out.viewBox).not.toMatch(/Infinity|NaN/);
    } finally {
      await page.close();
    }
  }, 60000);
});
