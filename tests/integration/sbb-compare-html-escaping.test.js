/**
 * HTML escaping in the sbb-compare HTML report.
 *
 * WHY: generateHtmlReport inserted file names and CLI values raw into attributes
 * (href, data-tooltip) and element text. The path validator rejects < > & but
 * accepts quotes, # % ? and spaces, so a file name such as x" data-pwn="1.svg
 * broke out of the href attribute. & cannot reach the report through a file
 * name (SHELL_METACHARACTERS in lib/security-utils.cjs rejects it), so it is
 * covered through --alignment object:<id> and a direct helper assertion.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'child_process';
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const require = createRequire(import.meta.url);

const COMPARER_PATH = path.join(__dirname, '../../sbb-compare.cjs');
// WHY inside the repo: the comparer only reads files under its cwd by default.
const TEMP_DIR = path.join(__dirname, '../.tmp-compare-html-escaping');
const RUN_TIMEOUT_MS = 120000;

/**
 * @param {string} body - SVG root attributes and children
 * @returns {string}
 */
function svgDoc(body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" ${body}</svg>`;
}

const PLAIN_SVG = svgDoc(
  `width="100" height="100" viewBox="0 0 100 100"><rect x="10" y="10" width="50" height="50" fill="blue"/>`
);

/**
 * Write the files into a fresh case dir, run the CLI there and return the report HTML.
 * @param {string} caseName - Sub-directory name for this case
 * @param {Record<string, string>} files - File name to SVG content
 * @param {string[]} cliArgs - File names and flags passed to sbb-compare
 * @returns {string} The report HTML
 */
function runAndReadReport(caseName, files, cliArgs) {
  const caseDir = path.join(TEMP_DIR, caseName);
  fs.mkdirSync(caseDir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    fs.writeFileSync(path.join(caseDir, name), content, 'utf8');
  }
  const run = spawnSync(
    'node',
    [COMPARER_PATH, ...cliArgs, '--no-html', '--out-diff', 'diff.png'],
    {
      cwd: caseDir,
      encoding: 'utf8',
      timeout: RUN_TIMEOUT_MS,
      env: { ...process.env, SVG_BBOX_NO_OPEN: '1' }
    }
  );
  if (run.error) {
    throw run.error;
  }
  // 0 = identical, 1 = different; 2 = error
  if (run.status !== 0 && run.status !== 1) {
    throw new Error(
      `sbb-compare exited ${run.status}\nstderr: ${run.stderr}\nstdout: ${run.stdout}`
    );
  }
  const reports = fs.readdirSync(caseDir).filter((n) => n.endsWith('_comparison.html'));
  expect(reports).toHaveLength(1);
  return fs.readFileSync(path.join(caseDir, reports[0]), 'utf8');
}

describe('sbb-compare HTML report escaping', () => {
  beforeAll(() => {
    fs.mkdirSync(TEMP_DIR, { recursive: true });
  });

  afterAll(() => {
    fs.rmSync(TEMP_DIR, { recursive: true, force: true });
  });

  it('escapeHtml encodes & < > " and \x27', () => {
    const { escapeHtml } = require('../../sbb-compare.cjs');
    expect(escapeHtml(`<a href="x">\x27&`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
    expect(escapeHtml(12.5)).toBe('12.5');
    expect(escapeHtml(null)).toBe('null');
  });

  it('toFileHref percent-encodes each path segment and keeps the separators', () => {
    const { toFileHref } = require('../../sbb-compare.cjs');
    expect(toFileHref(path.join('dir a', 'x"#?%&.svg'))).toBe('dir%20a/x%22%23%3F%25%26.svg');
    expect(toFileHref('y\x27.svg')).toBe('y&#39;.svg');
  });

  // WHY skip on Windows: " and ? are not legal in Windows file names.
  it.skipIf(process.platform === 'win32')(
    'file names with quotes, # % ? do not break out of attributes',
    () => {
      const name1 = 'x" data-pwn="1.svg';
      const name2 = 'y\x27#%?.svg';
      const html = runAndReadReport('names', { [name1]: PLAIN_SVG, [name2]: PLAIN_SVG }, [
        name1,
        name2
      ]);

      // The raw quote must not close the attribute.
      expect(html).not.toContain('" data-pwn="');
      expect(html).not.toContain('href="y\x27#');
      // Links: percent-encoded path segments, then HTML-escaped.
      expect(html).toContain('href="x%22%20data-pwn%3D%221.svg"');
      expect(html).toContain('href="y&#39;%23%25%3F.svg"');
      // Link text and tooltip: HTML-escaped file name.
      expect(html).toContain('>x&quot; data-pwn=&quot;1.svg</a>');
      expect(html).toContain('>y&#39;#%?.svg</a>');
      expect(html).toContain('Click to open original SVG file: x&quot; data-pwn=&quot;1.svg"');
    },
    RUN_TIMEOUT_MS
  );

  it(
    'an --alignment object id with & and " is escaped in the settings panel',
    () => {
      // The element id is a&b"c; in XML it is written with entities.
      const svg = svgDoc(
        `width="100" height="100" viewBox="0 0 100 100"><rect id="a&amp;b&quot;c" x="10" y="10" width="50" height="50" fill="blue"/>`
      );
      const html = runAndReadReport('alignment', { 'a1.svg': svg, 'a2.svg': svg }, [
        'a1.svg',
        'a2.svg',
        '--alignment',
        'object:a&b"c'
      ]);

      // JSON.stringify("a&b\"c") is "a&b\"c" (with the backslash), so the raw
      // report carried a bare " inside data-tooltip and a bare & in text.
      expect(html).not.toContain('Parameters: "a&b');
      expect(html).not.toContain('("a&b');
      expect(html).toContain('Alignment mode: object. Parameters: &quot;a&amp;b\\&quot;c&quot;"');
      expect(html).toContain('>object (&quot;a&amp;b\\&quot;c&quot;)</span>');
    },
    RUN_TIMEOUT_MS
  );

  it(
    'target=_blank file links in the report open with rel="noopener noreferrer"',
    () => {
      // WHY: target="_blank" without rel lets the opened page reach window.opener (UBS finding on
      // TRDD-D8X7HGBW). The two file links are the only target="_blank" anchors in the report.
      const svg = svgDoc(
        `width="100" height="100" viewBox="0 0 100 100"><rect x="10" y="10" width="50" height="50" fill="blue"/>`
      );
      const html = runAndReadReport('noopener', { 'n1.svg': svg, 'n2.svg': svg }, [
        'n1.svg',
        'n2.svg'
      ]);

      const blankAnchors = html.match(/<a [^>]*target="_blank"[^>]*>/g) || [];
      expect(blankAnchors.length).toBeGreaterThanOrEqual(2);
      for (const anchor of blankAnchors) {
        expect(anchor).toContain('rel="noopener noreferrer"');
      }
    },
    RUN_TIMEOUT_MS
  );
  it(
    'a hostile width attribute reaches the info panel only as a number',
    () => {
      // WHY: analyzeSvg reads width with parseFloat and viewBox from baseVal numbers,
      // so attribute text cannot reach the info panel. This guards that.
      const svg = svgDoc(
        `width="100&quot; data-pwn=&quot;1" height="100" viewBox="0 0 100 100"><rect x="10" y="10" width="50" height="50" fill="blue"/>`
      );
      const html = runAndReadReport('width', { 'w1.svg': svg, 'w2.svg': svg }, [
        'w1.svg',
        'w2.svg'
      ]);

      const widths = [
        ...html.matchAll(
          /From SVG width attribute\. \x27none\x27 means not specified\.">([^<]*)<\/span>/g
        )
      ].map((m) => m[1]);
      expect(widths).toEqual(['100', '100']);
      const viewBoxes = [...html.matchAll(/From SVG viewBox attribute\.">([^<]*)<\/span>/g)].map(
        (m) => m[1]
      );
      expect(viewBoxes).toEqual(['0 0 100 100', '0 0 100 100']);
    },
    RUN_TIMEOUT_MS
  );
});
