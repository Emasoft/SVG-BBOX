---
trdd-id: 60I023AM
title: Route every browser lookup through the one finder
column: complete
status: archived
created: 2026-12-10T10:17:39+0100
updated: 2026-12-10T13:21:50+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: refactor
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:17:39+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
implementation-commits: [40c40fe]
---

# Route every browser lookup through the one finder

## Task

Do after the detection card. Other places pick a browser on their own and miss Brave.

- browser-utils.cjs detectChrome() and openInChrome() (used by sbb-svg2png, sbb-extract, sbb-compare, sbb-fix-viewbox previews)
- sbb-test.cjs launchBrowserWithFallback (uses chrome-launcher getInstallations)
- scripts/verify-browser-detection.cjs
- tests/helpers/global-setup.js and tests/helpers/browser-test.js
- playwright.config.js (hard-codes channel chrome)
- Leave lib/chrome-pool.cjs untouched; nothing imports it.

## Acceptance

- [x] Preview opening picks the detected browser (unit test with a stub spawn)
- [x] sbb-test runs with Brave with no environment variable
- [x] Playwright config uses the detected executable path when channel chrome is not installed
- [x] Single test files for the changed modules pass

## Approval log

- 2026-12-10T10:17:39+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T11:55:23+0100 — column → dev by main-agent@svg-bbox.
- 2026-12-10T13:21:50+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Notes

- tests/integration/fbf-cross-runtime.test.js line 82 calls puppeteer.launch without executablePath, so it needs Puppeteer's own Chrome; use the finder.
- tests/integration/umd-href-and-margin-guards.test.js (like fbf-cross-runtime) launches Puppeteer without a browser path; without SVG_BBOX_BROWSER_PATH/PUPPETEER_EXECUTABLE_PATH both fail on this machine. With Brave given, 18/18 pass (parity verified 2026-12-10 after 613690b).
