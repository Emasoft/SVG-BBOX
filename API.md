# SvgVisualBBox.js - Browser API Documentation

Complete API reference for using `SvgVisualBBox.js` in web browsers.

---

## Table of Contents

- [Installation](#installation)
- [Quick Start](#quick-start)
- [Core Functions](#core-functions)
  - [waitForDocumentFonts()](#waitfordocumentfonts)
  - [getSvgElementVisualBBoxTwoPassAggressive()](#getsvgelementvisualbboxtwopassaggressive)
  - [getSvgElementsUnionVisualBBox()](#getsvgelementsunionvisualbbox)
  - [getSvgElementVisibleAndFullBBoxes()](#getsvgelementvisibleandfullbboxes)
  - [getSvgRootViewBoxExpansionForFullDrawing()](#getsvgrootviewboxexpansionforfulldrawing)
  - [showTrueBBoxBorder()](#showtruebboxborder)
  - [setViewBoxOnObjects()](#setviewboxonobjects)
- [FBF.SVG support](#fbfsvg-support)
  - [extractFbfFrame()](#extractfbfframe)
  - [describeFbf()](#describefbf)
  - [isFbfSvg()](#isfbfsvg)
  - [CLI integration](#cli-integration)
- [Options Reference](#options-reference)
- [Return Types](#return-types)
- [Error Handling](#error-handling)
- [Performance Tips](#performance-tips)
- [Examples](#examples)
- [Coordinate Systems](#coordinate-systems)
  - [Global vs Local Coordinates](#global-vs-local-coordinates)
  - [The Double-Transform Bug](#the-double-transform-bug)
  - [Workaround](#workaround-convert-global--local)
  - [Future API](#future-api)

---

## Installation

The right entry point is picked automatically by `package.json` exports — see
the [Choose your runtime](README.md#choose-your-runtime) cheatsheet in the
README for the full per-scenario table. Quick reference:

### Via CDN (browser `<script>` tag)

```html
<!-- Production: minified UMD, ~29 KB -->
<script src="https://unpkg.com/svg-bbox@latest/SvgVisualBBox.min.js"></script>

<!-- Or via jsDelivr (same file, second mirror) -->
<script src="https://cdn.jsdelivr.net/npm/svg-bbox@latest/SvgVisualBBox.min.js"></script>

<!-- Debug: unminified UMD, ~111 KB -->
<script src="https://unpkg.com/svg-bbox@latest/SvgVisualBBox.js"></script>
```

After loading, every API documented on this page is available under
`window.SvgVisualBBox.*`.

### Via npm / Bun (browser bundler, Bun, Node)

```bash
npm install svg-bbox
bun add svg-bbox            # alternatively
```

```js
// Browser bundler (Webpack, Vite, esbuild, Rollup, Parcel) — full library
import {
  extractFbfFrame,
  getSvgElementVisualBBoxTwoPassAggressive
} from 'svg-bbox';

// Bun (CJS or ESM) — full library
const { extractFbfFrame } = require('svg-bbox');

// Node.js (CJS or ESM) — FBF helpers + actionable stubs for DOM-bound fns
const { extractFbfFrame } = require('svg-bbox'); // CJS
import { extractFbfFrame } from 'svg-bbox'; // ESM (named or default)

// Slim FBF-only entry — works in every runtime, smallest dependency surface
const { extractFbfFrame } = require('svg-bbox/fbf'); // CJS
import { extractFbfFrame } from 'svg-bbox/fbf'; // ESM
```

In Node, the bbox functions (`getSvgElementVisualBBoxTwoPassAggressive`,
`getSvgElementsUnionVisualBBox`, `showTrueBBoxBorder`, …) need a real DOM.
Calling them directly throws an actionable error pointing at the
Puppeteer-injection pattern — see the
[Pattern C](README.md#pattern-c--bbox-computation-in-node-puppeteer-injection-pattern)
example in the README, or any of the shipped CLI tools.

### Which browser the CLI tools use

This page covers the library, which runs in whatever page loads it. The CLI
tools pick their browser (`SVG_BBOX_BROWSER_PATH`, `SVG_BBOX_BROWSER`,
`--browser`, `--browser-path`, ...) and the way to drive it (`--backend`
`puppeteer`, `puppeteer-attach`, `cdp`, `cdp-attach`, `launcher`,
`undetectable`, `auto`) as described in
[README Browser Configuration](README.md#browser-configuration);
`svg-bbox browsers` shows what is detected.

---

## Quick Start

```html
<!DOCTYPE html>
<html>
  <head>
    <script src="https://unpkg.com/svg-bbox@latest/SvgVisualBBox.min.js"></script>
  </head>
  <body>
    <svg id="mySvg" viewBox="0 0 200 100" width="400">
      <text
        id="greeting"
        x="100"
        y="50"
        text-anchor="middle"
        font-size="24"
        fill="black"
      >
        Hello SVG!
      </text>
    </svg>

    <script>
      (async () => {
        // Wait for fonts to load
        await SvgVisualBBox.waitForDocumentFonts();

        // Get accurate bounding box
        const bbox =
          await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive(
            '#greeting'
          );
        console.log('BBox:', bbox);
        // Output: {x: 45.2, y: 32.1, width: 109.6, height: 25.8}

        // Show visual debugging border
        const border = await SvgVisualBBox.showTrueBBoxBorder('#greeting');

        // Remove border after 3 seconds
        setTimeout(() => border.remove(), 3000);
      })();
    </script>
  </body>
</html>
```

---

## Core Functions

### `waitForDocumentFonts()`

Waits for all web fonts in the document to finish loading before measuring text.

#### Syntax

```javascript
await SvgVisualBBox.waitForDocumentFonts(document, timeoutMs);
```

#### Parameters

- **`document`** _(Document)_ - The document object. Default: `window.document`
- **`timeoutMs`** _(number)_ - Maximum time to wait in milliseconds. Default:
  `5000`

#### Returns

- **`Promise<void>`** - Resolves when fonts are ready or timeout is reached

#### Example

```javascript
// Wait for fonts with default 5-second timeout
await SvgVisualBBox.waitForDocumentFonts();

// Wait with custom timeout (10 seconds)
await SvgVisualBBox.waitForDocumentFonts(document, 10000);
```

#### Why This Matters

Text bounding boxes depend on loaded fonts. If you measure before fonts load,
you'll get incorrect results. Always call this before measuring text elements.

---

### `getSvgElementVisualBBoxTwoPassAggressive()`

Computes the **visual** bounding box for an SVG element, including stroke width,
filters, shadows, and all visual effects.

#### Syntax

```javascript
const bbox = await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive(
  element,
  options
);
```

#### Parameters

- **`element`** _(string | Element)_ - CSS selector string or DOM element
- **`options`** _(Object)_ - Configuration options (see
  [Options Reference](#options-reference))

#### Returns

- **`Promise<BBox | null>`** - Bounding box object or `null` if element is
  invisible

#### BBox Object

```typescript
{
  x: number,        // Left edge in SVG user units
  y: number,        // Top edge in SVG user units
  width: number,    // Width in SVG user units
  height: number    // Height in SVG user units
}
```

#### Example

```javascript
// Basic usage
const bbox =
  await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive('#myElement');

// With options
const bbox = await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive(
  document.getElementById('myPath'),
  {
    mode: 'unclipped', // Ignore viewBox clipping
    coarseFactor: 3, // Faster coarse pass
    fineFactor: 24, // More accurate fine pass
    useLayoutScale: true // Use element's actual rendered size
  }
);
```

#### Common Use Cases

**Measure text with custom fonts:**

```javascript
await SvgVisualBBox.waitForDocumentFonts();
const textBBox =
  await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive('#myText');
```

**Measure element with filters:**

```javascript
const blurredBBox =
  await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive(
    '#blurredElement'
  );
// Includes filter effects like blur, shadow, glow
```

**Measure transformed element:**

```javascript
const rotatedBBox =
  await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive(
    '#rotatedElement'
  );
// Accounts for rotation, scale, translate
```

---

### `getSvgElementsUnionVisualBBox()`

Computes the **union bounding box** for multiple SVG elements. The union bbox is
the smallest rectangle that contains all specified elements.

#### Syntax

```javascript
const bbox = await SvgVisualBBox.getSvgElementsUnionVisualBBox(
  targets,
  options
);
```

#### Parameters

- **`targets`** _(Array<string | Element>)_ - Array of CSS selectors, element
  IDs, or DOM elements. Must be non-empty.
- **`options`** _(Object)_ - Configuration options (same as
  `getSvgElementVisualBBoxTwoPassAggressive`)

#### Returns

- **`Promise<BBox | null>`** - Union bounding box object or `null` if all
  elements are invisible

#### Example

**Compute union of multiple elements:**

```javascript
const unionBBox = await SvgVisualBBox.getSvgElementsUnionVisualBBox([
  '#header',
  '#logo',
  '#title'
]);
console.log('Union bbox:', unionBBox);
// {x: 10, y: 5, width: 380, height: 95}
```

**With options:**

```javascript
const unionBBox = await SvgVisualBBox.getSvgElementsUnionVisualBBox(
  ['#elem1', '#elem2', '#elem3'],
  {
    mode: 'unclipped',
    coarseFactor: 3,
    fineFactor: 24
  }
);
```

#### Error Handling

```javascript
// ❌ Throws error if targets is empty
await SvgVisualBBox.getSvgElementsUnionVisualBBox([]);

// ❌ Throws error if elements are in different SVG roots
await SvgVisualBBox.getSvgElementsUnionVisualBBox([
  '#elemInSvg1',
  '#elemInSvg2'
]);
```

#### Use Cases

- Compute bounding box for a group of elements
- Determine the extent of a selection
- Calculate the area needed to contain multiple objects

---

### `getSvgElementVisibleAndFullBBoxes()`

Computes **two** bounding boxes:

1. **visible** - Content inside the current viewBox (respects clipping)
2. **full** - Entire drawing extent (ignores viewBox clipping)

#### Syntax

```javascript
const result = await SvgVisualBBox.getSvgElementVisibleAndFullBBoxes(
  svgElement,
  options
);
```

#### Parameters

- **`svgElement`** _(Element)_ - The `<svg>` element (must be an Element, not a
  selector)
- **`options`** _(Object)_ - Configuration options

#### Returns

```typescript
{
  visible: BBox | null,  // What's visible inside viewBox
  full: BBox | null      // Complete drawing extent
}
```

#### Example

```javascript
const svg = document.getElementById('mySvg');
const boxes = await SvgVisualBBox.getSvgElementVisibleAndFullBBoxes(svg);

console.log('Visible area:', boxes.visible);
// {x: 0, y: 0, width: 200, height: 100}

console.log('Full drawing:', boxes.full);
// {x: -50, y: -20, width: 300, height: 140}
```

#### Use Cases

**Fix missing viewBox:**

```javascript
const { full } = await SvgVisualBBox.getSvgElementVisibleAndFullBBoxes(svg);
if (full) {
  svg.setAttribute(
    'viewBox',
    `${full.x} ${full.y} ${full.width} ${full.height}`
  );
}
```

**Decide render mode:**

```javascript
const { visible, full } =
  await SvgVisualBBox.getSvgElementVisibleAndFullBBoxes(svg);

if (visible && full) {
  const hasContentOutsideViewBox =
    full.width > visible.width || full.height > visible.height;

  if (hasContentOutsideViewBox) {
    console.log('⚠️ Some content is clipped by viewBox');
  }
}
```

---

### `getSvgRootViewBoxExpansionForFullDrawing()`

Computes the **viewBox expansion** needed to include all content that extends
beyond the current viewBox. Useful for determining how much to expand the
viewBox to show the complete drawing.

#### Syntax

```javascript
const expansion = await SvgVisualBBox.getSvgRootViewBoxExpansionForFullDrawing(
  svgRootOrId,
  options
);
```

#### Parameters

- **`svgRootOrId`** _(string | SVGSVGElement)_ - The root `<svg>` element or its
  ID. Must have a valid viewBox attribute.
- **`options`** _(Object)_ - Configuration options (same as
  `getSvgElementVisualBBoxTwoPassAggressive`)

#### Returns

```typescript
{
  top: number,      // Expansion needed above current viewBox
  right: number,    // Expansion needed to the right
  bottom: number,   // Expansion needed below
  left: number,     // Expansion needed to the left
  fullBBox: BBox    // The full drawing bounding box
}
```

#### Example

**Check if content extends beyond viewBox:**

```javascript
const svg = document.getElementById('mySvg');
const expansion =
  await SvgVisualBBox.getSvgRootViewBoxExpansionForFullDrawing(svg);

if (
  expansion.top > 0 ||
  expansion.right > 0 ||
  expansion.bottom > 0 ||
  expansion.left > 0
) {
  console.log('Content extends beyond viewBox by:', expansion);
}
```

**Expand viewBox to fit all content:**

```javascript
const svg = document.getElementById('mySvg');
const expansion =
  await SvgVisualBBox.getSvgRootViewBoxExpansionForFullDrawing(svg);
const vb = svg.viewBox.baseVal;

// Apply expansion
svg.setAttribute(
  'viewBox',
  `${vb.x - expansion.left} ${vb.y - expansion.top} ` +
    `${vb.width + expansion.left + expansion.right} ` +
    `${vb.height + expansion.top + expansion.bottom}`
);
```

#### Error Handling

```javascript
// ❌ Throws error if not an SVG element
await SvgVisualBBox.getSvgRootViewBoxExpansionForFullDrawing('#myDiv');

// ❌ Throws error if SVG has no viewBox
await SvgVisualBBox.getSvgRootViewBoxExpansionForFullDrawing(
  '#svgWithoutViewBox'
);
```

#### Use Cases

- Detect clipped content in SVG files
- Auto-expand viewBox to show complete drawing
- Validate SVG viewBox coverage

---

### `showTrueBBoxBorder()`

Displays a **visual debugging border** around an element's true bounding box.
Perfect for debugging layout issues or verifying measurements.

#### Syntax

```javascript
const result = await SvgVisualBBox.showTrueBBoxBorder(selector, options);
```

#### Parameters

- **`selector`** _(string)_ - CSS selector for the target element
- **`options`** _(Object)_ - Border styling options

#### Options

```typescript
{
  theme: 'light' | 'dark' | 'auto',  // Color theme (default: 'auto')
  borderColor: string,                // Custom border color (CSS color)
  borderWidth: string,                // Border width (default: '2px')
  borderStyle: string,                // Border style (default: 'dashed')
  padding: number,                    // Extra padding in SVG units
  opacity: number                     // Border opacity 0-1 (default: 1)
}
```

#### Returns

```typescript
{
  remove: () => void,    // Function to remove the border
  element: HTMLElement   // The border overlay element
}
```

#### Example

**Auto-detected theme:**

```javascript
const result = await SvgVisualBBox.showTrueBBoxBorder('#myText');
// Auto-detects system dark/light mode

// Remove after 5 seconds
setTimeout(() => result.remove(), 5000);
```

**Force dark theme:**

```javascript
const result = await SvgVisualBBox.showTrueBBoxBorder('#myElement', {
  theme: 'dark' // Force dark border for light backgrounds
});
```

**Custom styling:**

```javascript
const result = await SvgVisualBBox.showTrueBBoxBorder('#myPath', {
  borderColor: 'red',
  borderWidth: '3px',
  borderStyle: 'solid',
  padding: 5,
  opacity: 0.8
});
```

**Debugging multiple elements:**

```javascript
const borders = [];
for (const id of ['elem1', 'elem2', 'elem3']) {
  const border = await SvgVisualBBox.showTrueBBoxBorder(`#${id}`, {
    theme: 'dark'
  });
  borders.push(border);
}

// Remove all borders
borders.forEach((b) => b.remove());
```

#### Features

- ✅ Auto-detects system dark/light theme
- ✅ Works with inline SVG, `<object>`, `<iframe>`, sprites
- ✅ Non-intrusive overlay (doesn't modify SVG)
- ✅ Follows SVG on scroll/resize
- ✅ Easy cleanup with `remove()`

---

### `setViewBoxOnObjects()`

Reframes the SVG's viewBox to focus on specific objects, with options for aspect
ratio and margins.

#### Syntax

```javascript
await SvgVisualBBox.setViewBoxOnObjects(svgElement, objectIds, options);
```

#### Parameters

- **`svgElement`** _(string | Element)_ - SVG element or selector
- **`objectIds`** _(string | string[])_ - Object ID(s) to focus on
- **`options`** _(Object)_ - Reframing options

#### Options

```typescript
{
  aspect: 'stretch' | 'meet' | 'slice',    // Legacy option for fitting (default: 'stretch')
  aspectRatioMode: 'meet' | 'slice',       // preserveAspectRatio mode (default: 'meet')
  align: string,                            // preserveAspectRatio alignment (default: 'xMidYMid')
  margin: number | string,                  // User units, or '10', '10px', '5%' (default: 0)
  visibility: 'unchanged' | 'show' | 'hide', // How to handle non-target visibility (default: 'unchanged')
  visibilityList: Object | null,           // Custom visibility map {id: 'visible'|'hidden'} (default: null)
  saveVisibilityList: boolean,             // Return visibility states for restoration (default: false)
  dryRun: boolean,                         // Compute but don't apply changes (default: false)
  bboxOptions: Object                      // Options passed to bbox computation (default: {})
}
```

#### Margin forms and errors

`margin` accepts:

- a finite number, in SVG user units (`10`);
- a string holding a number in user units (`'10'`);
- a string in screen pixels (`'10px'`), converted with the current scale
  (rendered width / viewBox width);
- a string in percent of the bounding-box diagonal (`'5%'`).

`setViewBoxOnObjects()` throws an `Error`, before it changes the SVG, when:

- `margin` is a string in any other form or unit (`'10em'`, `'5mm'`, `'2pt'`,
  `'abc'`): message `unsupported margin "<value>"`;
- `margin` is not a string and not a finite number (`Infinity`, `NaN`, an
  object): message `unsupported margin <value>`;
- `margin` is in `px` and there is no usable viewBox width, or the SVG renders 0
  px wide: message `cannot convert margin "<value>" from px to user units`. A 0
  viewBox width falls back to the `width` attribute, then to the rendered width,
  before this check. Use a margin in user units, or call it when the SVG has a
  non-zero rendered width.

Before v1.4.0 these cases were silently accepted: an unparsed string used a
margin of 0, a string like `1.2.3px` was truncated to `1.2px`, and a 0 width,
`Infinity`, `NaN` or a non-number wrote `Infinity` or `NaN` into the viewBox (a
`NaN` margin became 0).

#### Returns

```typescript
{
  newViewBox: string,                      // The new viewBox value
  oldViewBox: string,                      // The previous viewBox value
  bbox: BBox,                              // Computed bounding box
  visibilityList: Object | null,          // Saved visibility states (if saveVisibilityList: true)
  restore: () => void                      // Function to restore original state
}
```

#### Example

**Focus on a single element:**

```javascript
await SvgVisualBBox.setViewBoxOnObjects('svg', 'importantElement', {
  aspectRatioMode: 'meet',
  margin: 10
});
```

**Focus on multiple elements:**

```javascript
await SvgVisualBBox.setViewBoxOnObjects('svg', ['elem1', 'elem2', 'elem3'], {
  aspectRatioMode: 'meet',
  align: 'xMidYMid',
  margin: 20
});
```

**Dry run to preview changes:**

```javascript
const result = await SvgVisualBBox.setViewBoxOnObjects(
  '#mySvg',
  'targetElement',
  {
    margin: 15,
    dryRun: true
  }
);
console.log('Would set viewBox to:', result.newViewBox);
```

**Hide other elements while focusing:**

```javascript
const result = await SvgVisualBBox.setViewBoxOnObjects(
  '#mySvg',
  'focusElement',
  {
    visibility: 'hide',
    saveVisibilityList: true
  }
);

// Later, restore original visibility
result.restore();
```

---

## FBF.SVG support

`svg-bbox` natively understands the
[FBF.SVG (Frame-By-Frame SVG)](https://github.com/Emasoft/svg2fbf) format
produced by [`svg2fbf`](https://github.com/Emasoft/svg2fbf): a single
self-contained SVG where every animation frame lives in `<defs>` as a
`<g id="FRAME0000N">` and a single `<use id="PROSKENION">` swaps its
`xlink:href` across the frames via a discrete-mode `<animate>`.

The same FBF helpers are exposed from **every** entry point — browser CDN,
browser bundler, Bun, Node CJS, Node ESM, and the `svg-bbox/fbf` subpath. They
are pure string manipulation (no DOM, no canvas, no `fs`), so they run in any
JavaScript runtime.

### `extractFbfFrame()`

Pin a specific frame of an FBF.SVG and return a renderable SVG string ready for
any normal renderer (canvas, `<img>`, `<object>`, sharp, inkscape, sbb-svg2png,
…).

#### Syntax

```js
const result = extractFbfFrame(svgContent, frameNumber);
```

#### Parameters

- **`svgContent`** _(string, required)_ — the full FBF.SVG markup.
- **`frameNumber`** _(number, required)_ — 1-based frame number to extract.

#### Returns

```ts
{
  svg: string; // pinned-frame SVG, ready to render
  frameId: string; // canonical FRAMEnnnnn id selected
  frameNumber: number; // echoes the requested number
  totalFrames: number; // count of frames in the source FBF.SVG
}
```

#### Throws

Throws an `Error` with an actionable message when:

- `svgContent` is not a non-empty string
- `frameNumber` is not a positive integer
- the markup is not FBF.SVG (no `<use id="PROSKENION">` or no
  `<g id="FRAMEnnnnn">` defs) — error names `svg2fbf`'s URL
- `frameNumber` is out of range — error lists the available range, e.g.
  `"frame 99 not found. Available frames: 1..30 (30 total)."`

#### Example

```js
const { extractFbfFrame } = require('svg-bbox');
const fs = require('fs');

const fbf = fs.readFileSync('animation.fbf.svg', 'utf8');
const { svg, frameId, frameNumber, totalFrames } = extractFbfFrame(fbf, 7);
fs.writeFileSync('frame-7.svg', svg);
console.log(`Pinned ${frameId} (${frameNumber}/${totalFrames})`);
```

### `describeFbf()`

Inspect an SVG string and report whether it is FBF.SVG and what frames it
contains. Useful for previewing batch operations or surfacing a "this isn't
FBF.SVG" hint in a UI.

```js
const desc = describeFbf(svgContent);
// {
//   isFbf: boolean,
//   frames: Array<{ id: string, number: number, padWidth: number }>,
//   padWidth: number,    // dominant zero-pad width used by the file
//   minFrame: number,    // lowest frame number (0 if none)
//   maxFrame: number,    // highest frame number (0 if none)
//   hasProskenion: boolean
// }
```

### `isFbfSvg()`

Boolean-only form of `describeFbf()` for callers that only need a yes/no:

```js
if (isFbfSvg(content)) { … }
```

### CLI integration

Every shipped CLI tool that takes a single SVG input accepts `--fbf-frame N`,
which calls `extractFbfFrame()` internally before any other processing:

| Tool                     | What `--fbf-frame N` does                                                   |
| ------------------------ | --------------------------------------------------------------------------- |
| `sbb-getbbox`            | Compute the bbox of frame N                                                 |
| `sbb-extract`            | List / extract / export / rename objects as they appear at frame N          |
| `sbb-fix-viewbox`        | Repair the viewBox using frame N as the visual reference                    |
| `sbb-svg2png`            | Render frame N (also accepts list / range)                                  |
| `sbb-compare`            | Pin a frame on either side of the diff (`--fbf-frame-a/-b`)                 |
| `sbb-test`               | Test bbox accuracy on frame N                                               |
| `sbb-chrome-getbbox`     | Same as `sbb-getbbox` via Chrome's `.getBBox()`                             |
| `sbb-chrome-extract`     | Same as `sbb-extract` via Chrome's `.getBBox()`                             |
| `sbb-inkscape-getbbox`   | Same as `sbb-getbbox` via Inkscape (writes the pinned frame to a temp file) |
| `sbb-inkscape-extract`   | Same as `sbb-extract` via Inkscape                                          |
| `sbb-inkscape-text2path` | Convert text → path on frame N                                              |
| `sbb-inkscape-svg2png`   | Inkscape PNG render of frame N                                              |

Only `sbb-svg2png` accepts lists and ranges (`--fbf-frame 7,23,87`,
`--fbf-frame 1-30`); every other tool, `sbb-compare` included, takes a single
frame number and rejects a list, a range or text such as `2abc` with an error.
One exception remains: `sbb-getbbox` still reads such a value as its first
number (`7,23` pins frame 7) and treats `0` as no pin.

**No size limit applies to FBF.SVG inputs.** A multi-hour 60 fps vector
animation packs millions of frames into a single file, and `svg-bbox` reads it
without rejection (file-size checks in `lib/security-utils.cjs` are `Infinity`
by design).

---

## Options Reference

### Mode Options

- **`'unclipped'`** - Measure entire element, ignoring viewBox clipping
- **`'clipped'`** - Only measure what's visible inside viewBox

### Sampling Precision

- **`coarseFactor`** _(number)_ - Pixels per SVG unit for initial pass. Default:
  `3`
  - Lower = faster but less accurate
  - Higher = slower but more precise
- **`fineFactor`** _(number)_ - Pixels per SVG unit for refinement. Default:
  `24`
  - Used to refine edges found in coarse pass

### Layout Options

- **`useLayoutScale`** _(boolean)_ - Use element's actual rendered size.
  Default: `true`
  - `true`: Respects CSS transforms and layout
  - `false`: Uses only SVG coordinate system

---

## Return Types

### BBox

```typescript
interface BBox {
  x: number; // Left edge in SVG user units (GLOBAL coordinates)
  y: number; // Top edge in SVG user units (GLOBAL coordinates)
  width: number; // Width in SVG user units
  height: number; // Height in SVG user units
}
```

**⚠️ CRITICAL: All coordinates are in GLOBAL (root SVG) space**

All bounding box functions return coordinates in the **root SVG coordinate
system** after all transforms have been applied. If an element has transforms
(translate, rotate, scale, etc.), the returned coordinates reflect the
**transformed position**.

This is correct for visual rendering but causes issues when you need
**untransformed local coordinates** (e.g., for text-to-path conversion).

See [Coordinate Systems](#coordinate-systems) below for details and workarounds.

### BorderResult

```typescript
interface BorderResult {
  remove: () => void; // Removes the border overlay
  element: HTMLElement; // The overlay DOM element
}
```

---

## Error Handling

All async functions may reject with errors. Always use try-catch:

```javascript
try {
  const bbox =
    await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive('#myElement');
  if (bbox) {
    console.log('BBox:', bbox);
  } else {
    console.log('Element is invisible or fully clipped');
  }
} catch (error) {
  console.error('Failed to compute bbox:', error);
}
```

### Common Errors

**Element not found:**

```javascript
// ❌ Throws error if element doesn't exist
await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive('#nonexistent');

// ✅ Check element exists first
const element = document.querySelector('#myElement');
if (element) {
  const bbox =
    await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive(element);
}
```

**Font not loaded:**

```javascript
// ❌ May give wrong bbox if fonts not loaded
const bbox =
  await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive('#textElement');

// ✅ Always wait for fonts first
await SvgVisualBBox.waitForDocumentFonts();
const bbox =
  await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive('#textElement');
```

---

## Performance Tips

### 1. Reuse Elements

Don't query the DOM repeatedly:

```javascript
// ❌ Slow - queries DOM multiple times
for (let i = 0; i < 100; i++) {
  await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive('#myElement');
}

// ✅ Fast - query once, reuse element
const element = document.getElementById('myElement');
for (let i = 0; i < 100; i++) {
  await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive(element);
}
```

### 2. Adjust Sampling for Speed

For faster (but less accurate) measurements:

```javascript
const fastBBox = await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive(
  '#myElement',
  {
    coarseFactor: 2, // Lower = faster
    fineFactor: 12 // Lower = faster
  }
);
```

### 3. Batch Font Loading

Wait for fonts once, not per element:

```javascript
// ✅ Wait once
await SvgVisualBBox.waitForDocumentFonts();

// Then measure all text elements
const bboxes = await Promise.all(
  ['text1', 'text2', 'text3'].map((id) =>
    SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive(`#${id}`)
  )
);
```

### 4. Use `mode: 'clipped'` When Appropriate

If you only care about visible content:

```javascript
const visibleBBox =
  await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive('#myElement', {
    mode: 'clipped' // Faster, ignores content outside viewBox
  });
```

---

## Examples

### Example 1: Measure Text with Custom Font

```html
<svg viewBox="0 0 400 100">
  <text id="fancyText" x="200" y="50" font-family="CustomFont" font-size="32">
    Fancy Text
  </text>
</svg>

<script>
  (async () => {
    // Wait for CustomFont to load
    await SvgVisualBBox.waitForDocumentFonts(document, 10000);

    // Get accurate bbox
    const bbox =
      await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive(
        '#fancyText'
      );
    console.log('Text bbox:', bbox);
  })();
</script>
```

### Example 2: Debug Layout Issues

```javascript
// Show borders for all elements with a specific class
const elements = document.querySelectorAll('.debug-me');
const borders = [];

for (const el of elements) {
  const border = await SvgVisualBBox.showTrueBBoxBorder(`#${el.id}`, {
    theme: 'dark',
    borderColor: 'red'
  });
  borders.push(border);
}

// Remove all borders after 10 seconds
setTimeout(() => borders.forEach((b) => b.remove()), 10000);
```

### Example 3: Fix Broken SVG ViewBox

```javascript
const svg = document.getElementById('brokenSvg');

// Get full drawing extent
const { full } = await SvgVisualBBox.getSvgElementVisibleAndFullBBoxes(svg);

if (full) {
  // Fix viewBox
  svg.setAttribute(
    'viewBox',
    `${full.x} ${full.y} ${full.width} ${full.height}`
  );

  // Set reasonable dimensions
  svg.setAttribute('width', Math.round(full.width));
  svg.setAttribute('height', Math.round(full.height));

  console.log('✅ ViewBox fixed!');
}
```

### Example 4: Zoom to Element on Click

```javascript
document.querySelectorAll('.zoomable').forEach((element) => {
  element.addEventListener('click', async () => {
    const svg = element.closest('svg');
    await SvgVisualBBox.setViewBoxOnObjects(svg, element.id, {
      aspectRatioMode: 'meet',
      margin: 20
    });
  });
});
```

### Example 5: Measure Multiple Elements

```javascript
const ids = ['icon1', 'icon2', 'icon3', 'icon4'];

// Measure all in parallel
const bboxes = await Promise.all(
  ids.map((id) =>
    SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive(`#${id}`)
  )
);

// Create lookup table
const bboxMap = Object.fromEntries(ids.map((id, i) => [id, bboxes[i]]));

console.log('All bboxes:', bboxMap);
```

### Example 6: Compare getBBox() vs Visual BBox

```javascript
const element = document.getElementById('complexElement');

// Standard getBBox() (often wrong)
const standardBBox = element.getBBox();

// Accurate visual bbox
const visualBBox =
  await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive(element);

console.log('Standard getBBox():', standardBBox);
console.log('Visual BBox:', visualBBox);

// Show how much getBBox() was off
const widthDiff = Math.abs(visualBBox.width - standardBBox.width);
const heightDiff = Math.abs(visualBBox.height - standardBBox.height);

console.log(`Width difference: ${widthDiff.toFixed(2)} units`);
console.log(`Height difference: ${heightDiff.toFixed(2)} units`);
```

---

## Coordinate Systems

### Global vs Local Coordinates

**⚠️ IMPORTANT:** Understanding the difference between global and local
coordinates is critical for certain use cases (e.g., text-to-path conversion).

#### What Are Global Coordinates?

**Global coordinates** are measured in the **root SVG coordinate system** after
all parent transforms have been applied.

```html
<svg viewBox="0 0 200 200">
  <g transform="translate(50, 30) rotate(45)">
    <text id="myText" x="10" y="20">Hello</text>
  </g>
</svg>
```

For the text element above:

- **Local coordinates:** `x="10" y="20"` (before transforms)
- **Global coordinates:** After applying `translate(50, 30)` and `rotate(45)`,
  the text appears at a different position in the root SVG space

#### What This Library Returns

**All bbox functions return GLOBAL coordinates:**

```javascript
const bbox =
  await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive('#myText');
// bbox.x and bbox.y are in GLOBAL coordinates (after transforms)
```

This is **correct** for:

- ✅ Visual rendering
- ✅ Positioning overlays
- ✅ Measuring screen space
- ✅ Layout calculations

This is **WRONG** for:

- ❌ Text-to-path conversion (causes double-transform bug)
- ❌ Operations requiring untransformed coordinates
- ❌ Extracting element's original position/size

#### The Double-Transform Bug

When converting text to paths, you typically:

1. Get text bbox
2. Create path at bbox position
3. Apply same transforms as original text

**Problem:** If you use global bbox coordinates, transforms apply **twice**:

```javascript
// ❌ WRONG - Transforms apply twice!
const globalBBox =
  await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive('#text');
// globalBBox.x/y already include parent transforms

const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
path.setAttribute('d', pathData);
path.setAttribute('transform', textElement.getAttribute('transform'));
// BUG: transform applies on top of already-transformed coordinates
```

See [GitHub Issue #1](https://github.com/Emasoft/SVG-BBOX/issues/1) for details.

#### Workaround: Convert Global → Local

Until a native `getLocalBBox()` function is added, use **inverse matrix
transformation**:

```javascript
// Get Current Transformation Matrix (CTM)
const ctm = element.getCTM();

// Invert the matrix
function invertMatrix(m) {
  const det = m.a * m.d - m.b * m.c;
  if (Math.abs(det) < 1e-10) {
    throw new Error('Matrix is not invertible');
  }
  return {
    a: m.d / det,
    b: -m.b / det,
    c: -m.c / det,
    d: m.a / det,
    e: (m.c * m.f - m.d * m.e) / det,
    f: (m.b * m.e - m.a * m.f) / det
  };
}

// Get global bbox
const globalBBox =
  await SvgVisualBBox.getSvgElementVisualBBoxTwoPassAggressive(element);

// Convert to local coordinates
const inv = invertMatrix(ctm);
const corners = [
  { x: globalBBox.x, y: globalBBox.y },
  { x: globalBBox.x + globalBBox.width, y: globalBBox.y },
  { x: globalBBox.x, y: globalBBox.y + globalBBox.height },
  {
    x: globalBBox.x + globalBBox.width,
    y: globalBBox.y + globalBBox.height
  }
];

const localCorners = corners.map((c) => ({
  x: inv.a * c.x + inv.c * c.y + inv.e,
  y: inv.b * c.x + inv.d * c.y + inv.f
}));

const xs = localCorners.map((c) => c.x);
const ys = localCorners.map((c) => c.y);

const localBBox = {
  x: Math.min(...xs),
  y: Math.min(...ys),
  width: Math.max(...xs) - Math.min(...xs),
  height: Math.max(...ys) - Math.min(...ys)
};

console.log('Local bbox (untransformed):', localBBox);
```

#### Complete Example

See
[`examples/local-vs-global-coordinates.cjs`](https://github.com/Emasoft/SVG-BBOX/blob/main/examples/local-vs-global-coordinates.cjs)
for a complete working demonstration with:

- Multiple transform scenarios (translate, rotate, complex)
- Matrix inversion implementation
- Visualization with colored rectangles
- Side-by-side comparison of global vs local

#### Future API

A native `getLocalBBox()` function is under consideration that would return
coordinates in the element's **local coordinate system** (before transforms):

```javascript
// Proposed future API (not yet implemented)
const localBBox = await SvgVisualBBox.getSvgElementLocalBBox(
  '#transformedElement'
);
// Returns coordinates BEFORE parent transforms
```

Until this is implemented, use the matrix inversion workaround above.

#### Summary

| Coordinate System | When to Use                       | Current API   | Future API             |
| ----------------- | --------------------------------- | ------------- | ---------------------- |
| **Global**        | Visual rendering, overlays        | ✅ Available  | (same functions)       |
| **Local**         | Text-to-path, untransformed state | ⚠️ Workaround | `getLocalBBox()` (TBD) |

---

## Runtime Compatibility

### Browsers (full library, including bbox functions)

- **Chrome/Chromium**: ✅ Fully supported (recommended)
- **Firefox**: ⚠️ May have minor SVG rendering differences
- **Safari**: ⚠️ May have minor SVG rendering differences
- **Edge**: ✅ Chromium-based version fully supported

**⚠️ IMPORTANT:** For consistent results, always use Chrome/Chromium. Other
browsers have varying SVG support that may cause measurement discrepancies.

### JavaScript runtimes

| Runtime                         | Bbox functions                                                                                                                                                       | FBF helpers (`extractFbfFrame`, etc.) |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| Browser (`<script>` or bundler) | ✅                                                                                                                                                                   | ✅                                    |
| Bun (`require` or `import`)     | ✅ (full UMD)                                                                                                                                                        | ✅                                    |
| Node.js (CJS or ESM)            | ❌ direct call throws actionable error — use Puppeteer injection (see [README Pattern C](README.md#pattern-c--bbox-computation-in-node-puppeteer-injection-pattern)) | ✅ pure-string helpers, no DOM needed |

Node.js: `package.json` declares `"engines": { "node": ">=24.0.0" }`, so Node 24
or later is the supported version for every entry point.

---

## License

MIT License - see [LICENSE](./LICENSE) file for details.
