/**
 * Unit tests for repairSvgAttributes(svgMarkup, bbox) of sbb-getbbox.cjs.
 *
 * Pure string logic: no browser, no file system. Importing sbb-getbbox.cjs
 * does not start the CLI (require.main guard).
 *
 * Covered: no <svg> tag, all four attributes present, each attribute missing
 * alone, all missing with a bbox, null bbox, Number(x)||0 coercion (NaN,
 * undefined, numeric strings, injection string), only the first <svg> tag
 * rewritten, the \swidth= rule (stroke-width / data-width do not count),
 * negative and decimal values, self-closing <svg/>.
 *
 * Known defect pinned (not fixed here): a self-closing root <svg .../> keeps
 * its "/" inside the captured attributes, so new attributes are appended
 * after it and the tag loses its self-closing form (see that test).
 */

import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { repairSvgAttributes } = require('../../sbb-getbbox.cjs');

const BBOX = { x: 10, y: 20, width: 300, height: 150 };
const PAR = 'preserveAspectRatio="xMidYMid meet"';

describe('repairSvgAttributes', () => {
  it('returns the input unchanged when there is no <svg> tag', () => {
    const markup = '<html><body><p>no vector here</p></body></html>';
    expect(repairSvgAttributes(markup, BBOX)).toBe(markup);
  });

  it('returns the input unchanged when all four attributes are present', () => {
    const markup =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 50" width="50" height="50" preserveAspectRatio="none"><rect width="5" height="5"/></svg>';
    expect(repairSvgAttributes(markup, BBOX)).toBe(markup);
  });

  it('adds only viewBox from the bbox when viewBox is missing', () => {
    const markup =
      '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="40" preserveAspectRatio="none"><g/></svg>';
    expect(repairSvgAttributes(markup, BBOX)).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="50" height="40" preserveAspectRatio="none" viewBox="10 20 300 150"><g/></svg>'
    );
  });

  it('adds only width (bbox width) when width is missing', () => {
    const markup =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 40" height="40" preserveAspectRatio="none"><g/></svg>';
    expect(repairSvgAttributes(markup, BBOX)).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 40" height="40" preserveAspectRatio="none" width="300"><g/></svg>'
    );
  });

  it('adds only height (bbox height) when height is missing', () => {
    const markup =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 40" width="50" preserveAspectRatio="none"><g/></svg>';
    expect(repairSvgAttributes(markup, BBOX)).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 40" width="50" preserveAspectRatio="none" height="150"><g/></svg>'
    );
  });

  it('adds only preserveAspectRatio="xMidYMid meet" when it is missing', () => {
    const markup =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 40" width="50" height="40"><g/></svg>';
    expect(repairSvgAttributes(markup, BBOX)).toBe(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 50 40" width="50" height="40" ${PAR}><g/></svg>`
    );
  });

  it('appends all four in order viewBox, width, height, preserveAspectRatio', () => {
    const markup = '<svg xmlns="http://www.w3.org/2000/svg"><circle cx="5" cy="5" r="4"/></svg>';
    expect(repairSvgAttributes(markup, BBOX)).toBe(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 20 300 150" width="300" height="150" ${PAR}><circle cx="5" cy="5" r="4"/></svg>`
    );
  });

  it('with a null bbox adds only preserveAspectRatio', () => {
    const markup = '<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>';
    expect(repairSvgAttributes(markup, null)).toBe(
      `<svg xmlns="http://www.w3.org/2000/svg" ${PAR}><g/></svg>`
    );
  });

  it('with a null bbox and preserveAspectRatio present returns markup without size attributes', () => {
    const markup = '<svg xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none"><g/></svg>';
    expect(repairSvgAttributes(markup, null)).toBe(markup);
  });

  it('coerces NaN, undefined and non-numeric strings to 0 and keeps numeric strings', () => {
    const bbox = { x: NaN, y: undefined, width: 'abc', height: '12.5' };
    expect(repairSvgAttributes('<svg><g/></svg>', bbox)).toBe(
      `<svg viewBox="0 0 0 12.5" width="0" height="12.5" ${PAR}><g/></svg>`
    );
  });

  it('neutralises an attribute-injection string in the bbox to 0', () => {
    const bbox = { x: '1"><script>alert(1)</script>', y: 2, width: '3" onload="x', height: 4 };
    const out = repairSvgAttributes('<svg><g/></svg>', bbox);
    expect(out).toBe(`<svg viewBox="0 2 0 4" width="0" height="4" ${PAR}><g/></svg>`);
    expect(out).not.toContain('<script>');
    expect(out).not.toContain('onload');
  });

  it('rewrites only the first <svg> tag when several are present', () => {
    const markup =
      '<svg xmlns="http://www.w3.org/2000/svg"><svg x="5"><rect width="1" height="1"/></svg></svg>';
    expect(repairSvgAttributes(markup, BBOX)).toBe(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 20 300 150" width="300" height="150" ${PAR}><svg x="5"><rect width="1" height="1"/></svg></svg>`
    );
  });

  it('does not treat stroke-width= or data-width= as a width attribute', () => {
    const markup =
      '<svg viewBox="0 0 9 9" height="9" stroke-width="2" data-width="7" preserveAspectRatio="none"><g/></svg>';
    expect(repairSvgAttributes(markup, BBOX)).toBe(
      '<svg viewBox="0 0 9 9" height="9" stroke-width="2" data-width="7" preserveAspectRatio="none" width="300"><g/></svg>'
    );
  });

  it('does not treat data-height= as a height attribute', () => {
    const markup =
      '<svg viewBox="0 0 9 9" width="9" data-height="7" preserveAspectRatio="none"><g/></svg>';
    expect(repairSvgAttributes(markup, BBOX)).toBe(
      '<svg viewBox="0 0 9 9" width="9" data-height="7" preserveAspectRatio="none" height="150"><g/></svg>'
    );
  });

  it('writes negative and decimal bbox values as given', () => {
    const bbox = { x: -12.75, y: -0.5, width: 640.125, height: 0.25 };
    expect(repairSvgAttributes('<svg><g/></svg>', bbox)).toBe(
      `<svg viewBox="-12.75 -0.5 640.125 0.25" width="640.125" height="0.25" ${PAR}><g/></svg>`
    );
  });

  it('on a self-closing <svg/> appends after the "/" (pinned current behaviour, malformed output)', () => {
    // WHY pinned, not skipped: the regex <svg([^>]*)> captures the trailing
    // "/" as part of the attributes, so the rewrite yields `.../ viewBox=...>`
    // — the "/" ends up mid-tag and the element is no longer self-closing.
    // This is a library defect (reported, not fixed here); the test records
    // the real output so any change to it is noticed.
    const markup = '<svg xmlns="http://www.w3.org/2000/svg" width="10"/>';
    expect(repairSvgAttributes(markup, { x: 1, y: 2, width: 3, height: 4 })).toBe(
      `<svg xmlns="http://www.w3.org/2000/svg" width="10"/ viewBox="1 2 3 4" height="4" ${PAR}>`
    );
    expect(repairSvgAttributes('<svg/>', null)).toBe(`<svg/ ${PAR}>`);
  });
});
