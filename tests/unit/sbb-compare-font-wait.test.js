/**
 * Unit tests for the sbb-compare font wait (TRDD-HOVRENBA).
 *
 * WHY: the fixed 8 s sleep before each render was replaced by a capped wait
 * for document.fonts.ready. The sleep also fixed WHEN an animated SVG was
 * captured: an unpinned FBF.SVG was captured on frame 3 with the sleep and on
 * frame 1 without it. So an SVG that may animate keeps the fixed sleep, and
 * these tests pin which inputs take which path, how SVG_BBOX_FONT_TIMEOUT_MS
 * is read, and that the capped wait warns instead of failing silently.
 * waitForRenderSettle (TRDD-HYW6HHP5) pads a static render to the whole
 * configured wait, because an early capture made identical files differ.
 *
 * No browser is launched: waitForFontsReady gets a fake page.
 */

import { describe, it, expect, vi, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { getFontTimeoutMs, svgMayAnimate, waitForFontsReady, waitForRenderSettle } = require(
  path.join(ROOT, 'sbb-compare.cjs')
);
const { pinFrame } = require(path.join(ROOT, 'lib', 'fbf.cjs'));
const { FONT_TIMEOUT_MS } = require(path.join(ROOT, 'config', 'timeouts.cjs'));

const FIXTURES = path.join(ROOT, 'tests', 'fixtures');
const read = (/** @type {string} */ rel) => fs.readFileSync(path.join(FIXTURES, rel), 'utf8');

describe('getFontTimeoutMs (SVG_BBOX_FONT_TIMEOUT_MS)', () => {
  const saved = process.env.SVG_BBOX_FONT_TIMEOUT_MS;
  afterEach(() => {
    if (saved === undefined) delete process.env.SVG_BBOX_FONT_TIMEOUT_MS;
    else process.env.SVG_BBOX_FONT_TIMEOUT_MS = saved;
  });

  it('defaults to FONT_TIMEOUT_MS when unset', () => {
    delete process.env.SVG_BBOX_FONT_TIMEOUT_MS;
    expect(getFontTimeoutMs()).toBe(FONT_TIMEOUT_MS);
  });

  it.each(['', '  ', 'abc', '-5', 'NaN', 'Infinity'])('falls back to the default for %j', (raw) => {
    process.env.SVG_BBOX_FONT_TIMEOUT_MS = raw;
    expect(getFontTimeoutMs()).toBe(FONT_TIMEOUT_MS);
  });

  it.each([
    ['0', 0],
    ['2500', 2500],
    ['0.5', 1],
    ['1e12', 2147483647]
  ])('reads %j as %d ms', (raw, expected) => {
    process.env.SVG_BBOX_FONT_TIMEOUT_MS = raw;
    expect(getFontTimeoutMs()).toBe(expected);
  });
});

describe('svgMayAnimate (which inputs keep the fixed sleep)', () => {
  it('a static text SVG takes the font-wait path', () => {
    expect(svgMayAnimate(read('text/text-anchor.svg'))).toBe(false);
  });

  it('an unpinned FBF.SVG keeps the fixed sleep', () => {
    expect(svgMayAnimate(read('fbf-three-frames.fbf.svg'))).toBe(true);
  });

  it('a pinned FBF.SVG takes the font-wait path', () => {
    expect(svgMayAnimate(pinFrame(read('fbf-three-frames.fbf.svg'), 2).svg)).toBe(false);
  });

  it.each([
    '<svg:animate attributeName="x"/>',
    '<animateTransform type="rotate"/>',
    '<set to="red"/>',
    '<image href="a.gif"/>',
    '<feImage href="a.gif"/>',
    '<img src="a.gif">',
    '<video src="a.mp4">',
    '<style>@keyframes spin {}</style>',
    '<rect style="animation: spin 1s"/>'
  ])('matches %s', (markup) => {
    expect(svgMayAnimate(`<svg>${markup}</svg>`)).toBe(true);
  });

  it.each(['<settings/>', '<rect fill="url(#g)"/>', '<text>imagery</text>'])(
    'does not match %s',
    (markup) => {
      expect(svgMayAnimate(`<svg>${markup}</svg>`)).toBe(false);
    }
  );
});

describe('waitForFontsReady (capped, warns instead of failing silently)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('returns without a warning when the fonts are ready', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = { evaluate: vi.fn(async () => undefined) };
    await waitForFontsReady(page, 5000);
    expect(page.evaluate).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it('stops at the cap and warns when the fonts never become ready', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = { evaluate: vi.fn(() => new Promise(() => {})) };
    const t0 = Date.now();
    await waitForFontsReady(page, 50);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('not ready after 50 ms'));
  });

  it('warns when the page evaluation fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = {
      evaluate: vi.fn(async () => {
        throw new Error('target closed');
      })
    };
    await waitForFontsReady(page, 5000);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('font wait failed (target closed)'));
  });

  it('does not touch the page when the cap is 0', async () => {
    const page = { evaluate: vi.fn(async () => undefined) };
    await waitForFontsReady(page, 0);
    expect(page.evaluate).not.toHaveBeenCalled();
  });
});

describe('waitForRenderSettle (fonts first, then pad to the total wait)', () => {
  // WHY (TRDD-HYW6HHP5): with a capture right after fonts.ready, two renders of
  // the same SVG differed in anti-aliasing (5,888 px on one asset), while the
  // old fixed 8 s sleep gave identical renders (measured). So the whole
  // configured time must pass before the capture, even when fonts are ready.
  afterEach(() => vi.restoreAllMocks());
  // WHY the slack: Node timers can fire about 1 ms early as seen by Date.now().
  const SLACK = 5;

  it('pads to the total when the fonts are ready at once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = { evaluate: vi.fn(async () => undefined) };
    const t0 = Date.now();
    await waitForRenderSettle(page, 200);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(200 - SLACK);
    expect(page.evaluate).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
  });

  it('counts the font wait inside the total, not on top of it', async () => {
    const page = { evaluate: vi.fn(() => new Promise((resolve) => setTimeout(resolve, 1000))) };
    const t0 = Date.now();
    await waitForRenderSettle(page, 1200);
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeGreaterThanOrEqual(1200 - SLACK);
    // 1000 + 1200 = 2200 if the two waits were added; wide gap for a loaded suite.
    expect(elapsed).toBeLessThan(2000);
  });

  it('stops at the total and warns when the fonts never become ready', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = { evaluate: vi.fn(() => new Promise(() => {})) };
    const t0 = Date.now();
    await waitForRenderSettle(page, 1000);
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeGreaterThanOrEqual(1000 - SLACK);
    // 2000 if a pad were added after the capped font wait.
    expect(elapsed).toBeLessThan(1800);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('not ready after 1000 ms'));
  });

  it('still pads to the total when the page evaluation fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const page = {
      evaluate: vi.fn(async () => {
        throw new Error('target closed');
      })
    };
    const t0 = Date.now();
    await waitForRenderSettle(page, 200);
    expect(Date.now() - t0).toBeGreaterThanOrEqual(200 - SLACK);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('font wait failed (target closed)'));
  });

  it('returns at once and does not touch the page when the total is 0', async () => {
    const page = { evaluate: vi.fn(async () => undefined) };
    const t0 = Date.now();
    await waitForRenderSettle(page, 0);
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(page.evaluate).not.toHaveBeenCalled();
  });
});
