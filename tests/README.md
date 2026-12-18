# SVG Visual BBox Toolkit - Testing Guide

This directory contains comprehensive tests for the SVG Visual BBox Toolkit.

## Quick Start

```bash
# Install dependencies
pnpm install

# Install browser binaries
pnpm run install-browsers
# or: just install-browsers

# Run all tests
pnpm test
# or: just test

# Run with coverage
pnpm run test:coverage
# or: just test-coverage

# Run in watch mode (for development)
pnpm run test:watch
# or: just test-watch
```

## Test Structure

```
tests/
├── fixtures/          # SVG test files
│   ├── simple/        # Basic shapes (rect, circle, path, group)
│   ├── text/          # Text with CJK, Arabic, ligatures, textPath, tspan
│   ├── filters/       # Blur, drop-shadow, complex filter chains
│   ├── stroke/        # Thick strokes, markers, non-scaling stroke
│   ├── broken/        # Missing viewBox, invalid IDs, empty SVGs
│   ├── use-defs/      # <use>, <symbol>, gradients, patterns
│   └── transforms/    # Rotation, scaling, nested groups
├── unit/              # Unit tests for core library functions
├── integration/       # Integration tests for CLI tools
├── e2e/               # End-to-end tests with Playwright
└── helpers/           # Test utilities and browser helpers
```

## Test Categories

The file names below are the ones in this directory;
`ls tests/unit tests/integration tests/e2e` shows the current set.

### Unit Tests (Vitest)

Library functions, CLI parsers and helpers:

- **Library:** `two-pass-aggressive.test.js`, `outside-viewbox.test.js`,
  `preserve-aspect-ratio.test.js`, `textpath-and-references.test.js`,
  `edge-cases.test.js`, `fbf.test.js`
- **Browser detection and backends:** `ensure-browser.test.js`,
  `browser-backend.test.js`, `cdp-direct.test.js`,
  `browser-orphan-helpers.test.js`, `browser-utils.test.js`,
  `sbb-test-browser-fallback.test.js`, `sbb-test-newpage-leak.test.js`
- **CLI parsing, help and security:** `cli-arg-parser.test.js`,
  `sbb-compare-help.test.js`, `security-utils.test.js`
- **Inkscape helpers and config:** `inkscape-jitter.test.js`,
  `inkscape-running.test.js`, `playwright-config.test.js`

Run: `just test-unit` or `pnpm run test:unit`

### Integration Tests (Vitest)

CLI tools run on real SVG files, one file per tool or concern, for example:

- **Per tool:** `sbb-getbbox.test.js`, `sbb-extract.test.js`,
  `sbb-svg2png.test.js`, `sbb-svg2png-jpg-output.test.js`,
  `sbb-svg2png-fbf.test.js`, `sbb-svg2png-scale-range.test.js`,
  `sbb-fix-viewbox.test.js`, `sbb-fix-viewbox-units.test.js`,
  `sbb-compare.test.js`, `sbb-compare-fbf.test.js`,
  `sbb-compare-exit-codes.test.js`, `sbb-chrome-getbbox-options.test.js`,
  `sbb-chrome-extract-options.test.js`, `sbb-test-options.test.js`
- **Inkscape tools** (need Inkscape): `sbb-inkscape-extract.test.js`,
  `sbb-inkscape-svg2png.test.js`, `sbb-inkscape-text2path.test.js`,
  `inkscape-path-flag.test.js`
- **Rendering and accuracy:** `rasterization-pipeline.test.js`,
  `diff-score-accuracy.test.js`, `critical-regression.test.js`,
  `viewbox-regeneration-accuracy.test.js`,
  `reference-renderer-comparison.test.js`, `umd-href-and-margin-guards.test.js`
- **Security and backends:** `security-flags.test.js`, `cli-security.test.js`,
  `browser-backends.test.js`
- **Packaging and HTML output:** `package-installation.test.js`,
  `registry-installation.test.js`, `package-umd-export.test.js`,
  `fbf-cross-runtime.test.js`, `in-process-cli.test.js`,
  `html-preview-structure.test.js`, `html-preview-rendering.test.js`

Run: `just test-integration` or `pnpm run test:integration`

### E2E Tests (Playwright)

Files in `tests/e2e/` end in `.spec.js`:

- **html-list-interactive.spec.js** - The `--list` HTML page (ID validation,
  JSON export)
- **setViewBoxOnObjects.spec.js** - `setViewBoxOnObjects()` in a page
- **showTrueBBoxBorder.spec.js** - `showTrueBBoxBorder()` in a page

Run: `just test-e2e` or `pnpm run test:e2e`

## Test Fixtures

### Creating New Fixtures

1. Create SVG file in appropriate subdirectory under `tests/fixtures/`
2. Ensure SVG has proper structure:
   - Valid XML header: `<?xml version="1.0" encoding="UTF-8"?>`
   - xmlns attribute: `xmlns="http://www.w3.org/2000/svg"`
   - viewBox and dimensions (unless testing broken SVGs)
   - Elements with IDs for easy reference

Example:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">
  <rect id="test-element" x="50" y="50" width="100" height="80" fill="#3498db" />
</svg>
```

### Current Fixtures (25+ files)

- **Simple:** rect, circle, path, group
- **Text:** CJK, Arabic RTL, ligatures, textPath, nested tspan, text-anchor
- **Filters:** blur-10px, drop-shadow, filter-chain
- **Stroke:** thick-stroke, markers, non-scaling
- **Broken:** no-viewbox, no-dimensions, empty, invalid-ids, duplicate-ids
- **Use/Defs:** use-symbol, gradients
- **Transforms:** rotation, nested-groups
- **FBF.SVG:** `fbf-three-frames.fbf.svg` — minimal Frame-By-Frame SVG fixture
  (PROSKENION `<use>` + 3 single-color frames in `<defs>`) used by
  `--fbf-frame N` integration tests across every CLI tool. **Note:** XML
  comments in any fixture must not contain `--` (XML 1.0 forbids the sequence
  inside comments — DOMParser rejects the file with `malformed comment`).

### FBF.SVG cross-runtime tests

The `extractFbfFrame()` helper exists in three places (single-source-of-truth
`lib/fbf.cjs`, the inlined copy in `SvgVisualBBox.js` for browser bundle parity,
and the Node CJS shim `SvgVisualBBox.cjs` that re-exports from `lib/fbf.cjs`).
When you touch any of them, run/extend the regression test that pins all three
to the same fixture and compares output byte-for-byte — drift between the two
real implementations is the only realistic source of bugs in this code path.

## Browser Test Helpers

Located in `tests/helpers/browser-test.js`:

```javascript
import {
  createPageWithSvg,
  getBBoxById,
  closeBrowser,
  assertValidBBox
} from '../helpers/browser-test.js';

// Load SVG and create page
const page = await createPageWithSvg('simple/rect.svg');

// Get bbox for an element
const bbox = await getBBoxById(page, 'test-rect');

// Assert bbox is valid
assertValidBBox(bbox, { minWidth: 50, minHeight: 30 });

// Clean up
await page.close();
await closeBrowser(); // In afterAll hook
```

## Debugging Tests

### Vitest UI

Interactive test runner with GUI:

```bash
just test-ui
# or: pnpm run test:ui
```

Opens browser at `http://localhost:51204/__vitest__/`

### Node Inspector

Debug specific test file:

```bash
just test-debug tests/unit/two-pass-aggressive.test.js
```

Then open `chrome://inspect` in Chrome.

### Playwright Debug Mode

```bash
PWDEBUG=1 pnpm run test:e2e
```

Opens Playwright Inspector for step-by-step debugging.

### Screenshots and Videos

Playwright automatically captures:

- Screenshots on test failure
- Videos when tests fail (if configured)

Find them in:

- `test-results/` - Screenshots
- `playwright-report/` - HTML report with videos

## Coverage

Generate coverage report:

```bash
just test-coverage
# or: pnpm run test:coverage
```

Open in browser:

```bash
just coverage-report
```

Coverage thresholds (in `vitest.config.js`):

- Statements: 80%
- Branches: 70%
- Functions: 80%
- Lines: 80%

## CI/CD

Tests run automatically on:

- Push to main/develop branches
- Pull requests

See `.github/workflows/test.yml` for configuration.

### Platforms Tested

- **Linux (Ubuntu)** - Primary platform, all Node versions (18, 20, 22)
- **macOS** - Cross-platform compatibility
- **Windows** - Path handling, line endings

## Common Issues

### Browser Launch Fails

Install Chrome/Chromium:

```bash
# Install Puppeteer's Chromium
npx puppeteer browsers install chrome

# Install Playwright browsers
npx playwright install --with-deps chromium
```

### Font Loading Timeouts

Increase `fontTimeoutMs` in test options:

```javascript
await getBBoxById(page, 'cjk-text', { fontTimeoutMs: 10000 });
```

### Canvas Tainting Errors

Check if SVG references external resources without CORS headers. Tests should
use local fixtures to avoid this.

### Tests Hang

Check for:

- Unclosed browser pages: Always `await page.close()`
- Missing `await` keywords
- Infinite loops in evaluated code

## Best Practices

### Do's

✅ Use real SVG fixtures (no mocks) ✅ Test in real browser context
(Puppeteer/Playwright) ✅ Close pages and browsers properly ✅ Use descriptive
test names ✅ Group related tests with `describe` blocks ✅ Add comments
explaining complex assertions ✅ Test edge cases and error conditions

### Don'ts

❌ Don't mock the browser or DOM ❌ Don't skip cleanup (`afterAll`,
`page.close()`) ❌ Don't use hard-coded paths (use helpers) ❌ Don't test
implementation details ❌ Don't create flaky tests (use proper waits) ❌ Don't
commit failing tests

## Writing New Tests

### Unit Test Template

```javascript
import { describe, it, expect, afterAll } from 'vitest';
import {
  createPageWithSvg,
  getBBoxById,
  closeBrowser
} from '../helpers/browser-test.js';

describe('My Feature', () => {
  afterAll(async () => {
    await closeBrowser();
  });

  it('should do something', async () => {
    const page = await createPageWithSvg('simple/rect.svg');
    const bbox = await getBBoxById(page, 'test-rect');

    expect(bbox).toBeTruthy();
    expect(bbox.width).toBeGreaterThan(0);

    await page.close();
  });
});
```

### Integration Test Template

```javascript
import { describe, it, expect } from 'vitest';
import { runCLI } from '../helpers/browser-test.js';
import fs from 'fs';

describe('My CLI Tool', () => {
  it('should process SVG correctly', async () => {
    const { stdout, stderr, exitCode } = await runCLI('my-tool.js', [
      'input.svg'
    ]);

    expect(exitCode).toBe(0);
    expect(stderr).toBe('');

    // Check output files
    const output = fs.readFileSync('output.svg', 'utf8');
    expect(output).toContain('expected content');
  });
});
```

## Performance

- **Parallel execution:** 1 test file at a time on a developer machine, vitest's
  default in CI (`vitest.config.js`). Override with `VITEST_MAX_WORKERS`
- **Memory cap:** the run is killed when its processes pass 4096 MB of RAM in
  total (`SBB_TEST_MEM_MB`, sampled every second; not in CI or on Windows)
- **Canvas in tests:** the shared browser keeps canvases in normal memory to
  stay under the cap. `SBB_TEST_GPU=1` uses the GPU, as users' browsers do
- **Browser reuse:** Shared browser instance across tests
- **Fixture caching:** SVG files loaded once
- **Timeout:** 30 minutes per test (browser operations can be slow)

## Contributing

Before submitting PR:

1. Run full test suite: `just ci`
2. Ensure all tests pass locally
3. Check coverage meets thresholds
4. Add tests for new features
5. Update fixtures if needed

## Support

- **Vitest docs:** https://vitest.dev
- **Playwright docs:** https://playwright.dev
- **Puppeteer docs:** https://pptr.dev
- **Project issues:** Create GitHub issue with failing test
