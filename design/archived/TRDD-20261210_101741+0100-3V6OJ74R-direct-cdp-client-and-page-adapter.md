---
trdd-id: 3V6OJ74R
title: Direct CDP client and page adapter
column: complete
status: archived
created: 2026-12-10T10:17:41+0100
updated: 2026-12-10T13:21:40+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: feature
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:17:41+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
implementation-commits: [9ba3aa0]
---

# Direct CDP client and page adapter

## Task

Do after the detection card. New lib/cdp-direct.cjs (CommonJS, global fetch and WebSocket, no new runtime dependency), adapted from the MIT projects undetectable-io/chromium-cdp-mcp (discoverWs, openCdp, tab handling) and undetectable-io/Undetectable-browser-MCP (local API client).

Page and browser surface to implement, nothing else (anything else throws): browser newPage, pages, close, disconnect, process, wsEndpoint; page evaluate (function plus JSON args), setContent (waitUntil load or domcontentloaded, timeout), addScriptTag({path}), setViewport, screenshot ({path, type png, omitBackground, fullPage, clip}), setDefaultTimeout, setDefaultNavigationTimeout, on(console|pageerror), url, isClosed, close.

Match Puppeteer: evaluate is Runtime.callFunctionOn with returnByValue and awaitPromise; setContent is document.open/write/close then the lifecycle event; screenshot clip needs scale 1 and captureBeyondViewport; omitBackground uses Emulation.setDefaultBackgroundColorOverride alpha 0 and resets it; default viewport 800x600.
Isolation: Target.createBrowserContext per run, disposed on exit. Pending calls reject on target crash, detach or socket close. Timeout from SVG_BBOX_CDP_TIMEOUT.

## Acceptance

- [x] Unit tests against a fake CDP endpoint cover id matching, timeout, socket close, exceptionDetails and context disposal
- [x] bun run typecheck passes for the new file

## Approval log

- 2026-12-10T10:17:41+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T11:55:24+0100 — column → dev by main-agent@svg-bbox.
- 2026-12-10T13:21:40+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).
