/**
 * Integration test: ViewBox Regeneration Accuracy
 *
 * CRITICAL BUG DISCOVERY TEST:
 * This test exposed a fundamental issue where regenerating viewBox from
 * visual content produces 75-95% pixel differences compared to original SVG,
 * even though the visual content is identical.
 *
 * WHAT THIS TEST DOES:
 * 1. Takes an SVG file
 * 2. Creates an exact duplicate (should be 0% difference)
 * 3. Forces viewBox regeneration on the duplicate using sbb-fix-viewbox --force
 * 4. Checks that the regenerated viewBox covers the drawing extent measured in a
 *    browser, each edge at most a small tolerance outside it (TRDD-HYW6HHP5;
 *    sbb-compare cannot compare original and regenerated: their aspect ratios differ)
 *
 * HISTORICAL BEHAVIOR (BUG, as first found):
 * - Duplicate vs duplicate: 0% difference ✓
 * - Original vs force-regenerated: 75-95% difference ✗
 *
 * CHECKED NOW:
 * - Original vs duplicate: 0% difference (sbb-compare)
 * - Regenerated viewBox covers the browser-measured drawing extent (no sbb-compare)
 *
 * POSSIBLE ROOT CAUSES:
 * 1. SvgVisualBBox.getSvgElementVisibleAndFullBBoxes() returns incorrect bbox
 * 2. sbb-fix-viewbox serialization changes content structure
 * 3. sbb-compare rendering uses different browser defaults
 * 4. ViewBox calculation doesn't account for all visual elements
 *
 * WHY THIS IS CRITICAL:
 * - If viewBox regeneration changes rendering, the tool is broken
 * - Users cannot trust sbb-fix-viewbox for production SVGs
 * - The entire premise of "visual bbox you can trust" is invalidated
 *
 * @vitest-environment node
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { JSDOM } from 'jsdom';
// NOTE: os.tmpdir() NOT used - we use project-relative temp dir for security
import { CLI_TIMEOUT_MS } from '../../config/timeouts.js';

// CLI_EXEC_TIMEOUT: Timeout for CLI tool execution in integration tests
// WHY * 4 (was * 2): release-pipeline parallel load — see sibling test files.
const CLI_EXEC_TIMEOUT = CLI_TIMEOUT_MS * 4;

// Make this test optional by checking for ENABLE_VIEWBOX_ACCURACY_TEST env var
const testIfEnabled = process.env.ENABLE_VIEWBOX_ACCURACY_TEST ? it : it.skip;

describe('ViewBox Regeneration Accuracy (Critical Bug Discovery)', () => {
  let tempDir;
  // extent: drawing extent measured in a browser render (TRDD-HYW6HHP5).
  // tolerance: how far outside that extent each regenerated viewBox edge may lie.
  const testSvgs = [
    {
      name: 'alignment_table',
      path: 'assets/alignment_table_svg_preserveAspectRatio_attribute_diagram.svg',
      description: 'Alignment table diagram with 100% dimensions',
      extent: { left: 0, top: 0, right: 553.2, bottom: 333.6 },
      tolerance: 0.6
    },
    {
      name: 'text_to_path',
      path: 'assets/test_text_to_path_advanced.svg',
      description: 'Text-to-path SVG with complex layout',
      extent: { left: -804.4, top: 0, right: 1528, bottom: 2892.8 },
      tolerance: 1.0
    }
  ];

  beforeAll(() => {
    // CRITICAL: Use project-relative temp directory, NOT system /tmp
    // The security utils block paths outside process.cwd() to prevent path traversal
    // Using os.tmpdir() (/tmp on macOS/Linux) causes sbb-fix-viewbox to exit with code 10
    const baseTempDir = path.join(process.cwd(), 'tests', 'tmp');
    if (!fs.existsSync(baseTempDir)) {
      fs.mkdirSync(baseTempDir, { recursive: true });
    }
    tempDir = fs.mkdtempSync(path.join(baseTempDir, 'viewbox-accuracy-test-'));
    console.log(`\n  Test directory: ${tempDir}`);
  });

  afterAll(() => {
    if (tempDir && fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  testSvgs.forEach((svg) => {
    describe(`${svg.name}: ${svg.description}`, () => {
      let originalPath;
      let duplicatePath;
      let regeneratedPath;

      beforeAll(() => {
        originalPath = path.join(process.cwd(), svg.path);
        duplicatePath = path.join(tempDir, `${svg.name}_duplicate.svg`);
        regeneratedPath = path.join(tempDir, `${svg.name}_regenerated.svg`);

        // Create exact duplicate
        fs.copyFileSync(originalPath, duplicatePath);
      });

      testIfEnabled('should show 0% difference between original and duplicate', () => {
        // WHY --out-diff into tempDir (TRDD-HYW6HHP5): without it sbb-compare writes
        // <a>_vs_<b>_diff.png into its cwd, the repo root, and the file stays there.
        const result = spawnSync(
          'node',
          [
            'sbb-compare.cjs',
            originalPath,
            duplicatePath,
            '--no-html',
            '--out-diff',
            path.join(tempDir, `${svg.name}_duplicate_diff.png`)
          ],
          {
            cwd: process.cwd(),
            encoding: 'utf8',
            timeout: CLI_EXEC_TIMEOUT
          }
        );

        expect(result.status).toBe(0);

        // Extract difference percentage from output
        const diffMatch = result.stdout.match(/Difference:\s+(\d+\.?\d*)%/);
        expect(diffMatch).not.toBeNull();

        const diffPercentage = parseFloat(diffMatch[1]);
        expect(diffPercentage).toBe(0);

        console.log(`    ✓ Original vs duplicate: ${diffPercentage}% difference`);
      });

      testIfEnabled('should regenerate viewBox with --force', () => {
        const result = spawnSync(
          'node',
          ['sbb-fix-viewbox.cjs', duplicatePath, regeneratedPath, '--force'],
          {
            cwd: process.cwd(),
            encoding: 'utf8',
            timeout: CLI_EXEC_TIMEOUT
          }
        );

        expect(result.status).toBe(0);
        expect(fs.existsSync(regeneratedPath)).toBe(true);
        expect(result.stdout).toContain('Fixed SVG saved to');

        console.log(`    ✓ ViewBox regenerated successfully`);
      });

      testIfEnabled(
        'should write a regenerated viewBox that covers the drawing (browser-measured extent)',
        () => {
          // WHY NO sbb-compare HERE (TRDD-HYW6HHP5): original and regenerated differ in aspect
          // ratio, so sbb-compare aborts on the aspect check and reports 100% without
          // comparing any pixel; a "<5%" or ">50%" expectation then passes or fails for any
          // viewBox. Instead check the regenerated root viewBox against the drawing extent
          // measured in a browser (svg.extent), allowing each edge at most svg.tolerance
          // outside it. Covering = no clip; the tolerance bounds the 0.5-grid rounding.
          const content = fs.readFileSync(regeneratedPath, 'utf8');
          const dom = new JSDOM(content, { contentType: 'image/svg+xml' });
          const viewBox = dom.window.document.documentElement.getAttribute('viewBox');
          expect(viewBox).toBeTruthy();

          const [x, y, width, height] = String(viewBox)
            .trim()
            .split(/[\s,]+/)
            .map(Number);
          const left = x;
          const top = y;
          const right = x + width;
          const bottom = y + height;
          console.log(`    Regenerated viewBox: "${viewBox}" (right ${right}, bottom ${bottom})`);

          const { extent, tolerance } = svg;
          expect(left).toBeLessThanOrEqual(extent.left);
          expect(top).toBeLessThanOrEqual(extent.top);
          expect(right).toBeGreaterThanOrEqual(extent.right);
          expect(bottom).toBeGreaterThanOrEqual(extent.bottom);
          expect(extent.left - left).toBeLessThanOrEqual(tolerance);
          expect(extent.top - top).toBeLessThanOrEqual(tolerance);
          expect(right - extent.right).toBeLessThanOrEqual(tolerance);
          expect(bottom - extent.bottom).toBeLessThanOrEqual(tolerance);
        }
      );

      testIfEnabled('should extract and compare viewBox values', () => {
        // Read original viewBox
        const originalContent = fs.readFileSync(originalPath, 'utf8');
        const originalViewBox = originalContent.match(/viewBox="([^"]*)"/)?.[1];
        const originalWidth = originalContent.match(/width="([^"]*)"/)?.[1];
        const originalHeight = originalContent.match(/height="([^"]*)"/)?.[1];

        // Read regenerated viewBox
        const regeneratedContent = fs.readFileSync(regeneratedPath, 'utf8');
        const regeneratedViewBox = regeneratedContent.match(/viewBox="([^"]*)"/)?.[1];
        const regeneratedWidth = regeneratedContent.match(/width="([^"]*)"/)?.[1];
        const regeneratedHeight = regeneratedContent.match(/height="([^"]*)"/)?.[1];

        console.log(`\n    Original viewBox: "${originalViewBox}"`);
        console.log(`    Original dimensions: ${originalWidth} × ${originalHeight}`);
        console.log(`    Regenerated viewBox: "${regeneratedViewBox}"`);
        console.log(`    Regenerated dimensions: ${regeneratedWidth} × ${regeneratedHeight}\n`);

        // Document the differences
        expect(originalViewBox).toBeDefined();
        expect(regeneratedViewBox).toBeDefined();

        // ViewBox values WILL be different - this is CORRECT behavior
        // --force mode regenerates viewBox from visual content, which may differ
        // from the original's manually-set viewBox (e.g., with padding/margin)
        expect(originalViewBox).not.toBe(regeneratedViewBox);

        // CRITICAL: Dimension preservation depends on original dimension type
        // Bug fix 2026-01-05: PERCENTAGE dimensions MUST be preserved (100% → 100%)
        // But FIXED PIXEL dimensions SHOULD be regenerated to match new viewBox
        const isPercentageWidth = originalWidth && originalWidth.includes('%');
        const isPercentageHeight = originalHeight && originalHeight.includes('%');

        if (isPercentageWidth || isPercentageHeight) {
          // Percentage dimensions: MUST be preserved exactly
          expect(regeneratedWidth).toBe(originalWidth);
          expect(regeneratedHeight).toBe(originalHeight);
          console.log(`    ✓ Percentage dimensions preserved`);
        } else {
          // Fixed pixel dimensions: Regenerated from viewBox (will differ)
          // WHY: Original SVG may have incorrect/arbitrary dimensions
          // The regenerated dimensions match the computed visual bbox
          expect(regeneratedWidth).toBeDefined();
          expect(regeneratedHeight).toBeDefined();
          console.log(`    ✓ Fixed pixel dimensions regenerated from viewBox`);
        }
      });
    });
  });

  describe('Bug Investigation Notes', () => {
    it('should document potential root causes', () => {
      const bugReport = {
        symptom:
          'ViewBox regeneration from identical visual content produces 75-95% pixel differences',
        impact: 'Critical - invalidates the entire premise of "visual bbox you can trust"',
        potentialCauses: [
          'SvgVisualBBox.getSvgElementVisibleAndFullBBoxes() returns incorrect coordinates',
          'sbb-fix-viewbox changes SVG structure during serialization',
          'Browser rendering differences due to viewBox coordinate changes',
          'Missing visual elements in bbox calculation (filters, masks, clip-paths)',
          'Coordinate precision loss during string serialization',
          'preserveAspectRatio attribute affecting rendering differently'
        ],
        nextSteps: [
          'Add debug logging to sbb-fix-viewbox to show computed bbox values',
          'Compare DOM structure before/after regeneration',
          'Test with simpler SVGs to isolate the issue',
          'Verify browser rendering is identical in headless Chrome',
          'Check if XMLSerializer changes attribute order or values'
        ]
      };

      console.log('\n  Bug Report:', JSON.stringify(bugReport, null, 2), '\n');
      expect(bugReport.symptom).toBeDefined();
    });
  });
});
