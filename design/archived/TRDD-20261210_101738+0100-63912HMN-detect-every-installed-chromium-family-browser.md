---
trdd-id: 63912HMN
title: Detect every installed Chromium-family browser
column: complete
status: archived
created: 2026-12-10T10:17:38+0100
updated: 2026-12-10T11:55:08+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: feature
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:17:38+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
implementation-commits: [65c8508]
---

# Detect every installed Chromium-family browser

## Task

Files: lib/ensure-browser.cjs, svg-bbox.cjs, lib/help-formatter.cjs, tests/unit/ensure-browser.test.js.
Today findBrowser() only knows Chrome and Chromium, so a Brave-only machine would download Chrome.

## Design

- Candidate table with ids chrome, chrome-beta, chrome-dev, chrome-canary, chromium, brave, brave-beta, brave-nightly, edge, edge-beta, edge-dev, vivaldi, opera, arc; paths for macOS (/Applications and ~/Applications), Linux (PATH names and /opt paths) and Windows (LOCALAPPDATA, PROGRAMFILES, PROGRAMFILES(X86)). Only the macOS Brave path is verified; comment the others as unverified.
- Precedence: SVG_BBOX_BROWSER_PATH, PUPPETEER_EXECUTABLE_PATH, CHROME_PATH, CHROME_BIN, then SVG_BBOX_BROWSER=<id> (unknown id or not installed is an error that lists the ids), then Puppeteer bundled browser, then system browsers in table order, then the Playwright chromium cache.
- A relative explicit path is rejected with a clear error. An absolute path that does not exist warns and continues.
- findBrowser() keeps returning {path, source} and adds id and label. New listBrowsers() returns every installed one; platform, home and env are injectable for tests. Keep the CHROME_PATHS and CHROMIUM_PATHS exports.
- ensureBrowserSync() never downloads when any browser is found.
- New command svg-bbox browsers: id, label, version (<path> --version, 5 s timeout), path, source, which one would be used, and whether a debuggable browser answers http://127.0.0.1:9222/json/version.
- Add SVG_BBOX_BROWSER to COMMON_ENV_VARS.

## Acceptance

- [x] tests/unit/ensure-browser.test.js passes, including new cases for precedence, unknown id and no-download
- [x] With no SVG_BBOX variable set, sbb-getbbox works and findBrowser reports id brave
- [x] svg-bbox browsers lists Brave with its version
- [x] ~/.cache/puppeteer holds no downloaded browser
- [x] bun run typecheck and bun run lint pass

## Approval log

- 2026-12-10T10:17:38+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T10:45:53+0100 — column → dev by main-agent@svg-bbox.
- 2026-12-10T11:55:08+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Notes

- Rejecting a relative explicit browser path is a behaviour change; list it in the changelog.
- tests/unit/ensure-browser.test.js 'should be able to launch browser with detected path' downloads Chrome into the real ~/.cache/puppeteer even with SVG_BBOX_SKIP_BROWSER_DOWNLOAD=1 set, and left a broken install. The tests must use a temp cache or a stub and never download.
- Deviation from the approved plan: no memoization of the browser scan. It is a few dozen existsSync calls, and a cache would need resetting whenever tests change the environment.
- 2026-12-10 Precedence changed after review: CHROME_PATH and CHROME_BIN rank after Puppeteer's bundled browser, because CI runners set CHROME_BIN and it would silently switch the rendering browser. Order: SVG_BBOX_BROWSER_PATH, PUPPETEER_EXECUTABLE_PATH, SVG_BBOX_BROWSER, bundled, CHROME_PATH, CHROME_BIN, system, Playwright cache.
