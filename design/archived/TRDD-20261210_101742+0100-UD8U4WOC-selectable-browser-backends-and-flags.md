---
trdd-id: UD8U4WOC
title: Selectable browser backends and flags
column: complete
status: archived
created: 2026-12-10T10:17:42+0100
updated: 2026-12-11T06:13:01+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: feature
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:17:42+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
implementation-commits: [df93d68]
blocked-by: []
pre-block-column: 
---

# Selectable browser backends and flags

## Task

Do after the CDP adapter. One selector, --backend and SVG_BBOX_BACKEND: puppeteer (default), puppeteer-attach, cdp, cdp-attach, undetectable, launcher (chrome-launcher then puppeteer.connect), auto (default, or cdp-attach when no browser is installed but 127.0.0.1:9222 answers). --cdp-url gives the attach address, --cdp-allow-remote permits a non-loopback host, --undetectable-profile and --undetectable-keep-open, --browser and --browser-path.
SBB_BROWSER_WS keeps forcing puppeteer-attach (test mode unchanged).
Track ownership per browser object (WeakMap): attached browsers are only disconnected and only our context or tab is closed; Browser.close is never sent to them. Launched ones are closed, killed and their temp profile removed on every exit path.
Wire into lib/puppeteer-utils.cjs launchOrConnect and safeShutdown, lib/cli-utils.cjs parsers, lib/help-formatter.cjs.

## Acceptance

- [x] sbb-getbbox and sbb-svg2png give results within 4 px on puppeteer, puppeteer-attach, cdp, cdp-attach and launcher with Brave
- [x] Attach backends leave the pre-existing tab list unchanged and the browser running
- [x] No browser process or temp profile is left after any backend run
- [x] Undetectable flow passes against a mock server (start, failure, stop only if started)
- [x] Non-loopback cdp url is refused without --cdp-allow-remote

## Approval log

- 2026-12-10T10:17:42+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T14:31:38+0100 — column → dev by main-agent@svg-bbox.
- 2026-12-10T17:08:29+0100 — column → blocked by main-agent@svg-bbox.
- 2026-12-11T06:13:01+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Notes

Committed in df93d68. Box 3 stays open: runs that hit the older hang (NMBE4SZ7) left orphaned Brave helpers. Box 1 passed, but the paired test needed retries under load for the same reason.
Worker decisions: precedence is --backend, then SVG_BBOX_BACKEND, then SBB_BROWSER_WS, then puppeteer. Flags become env vars so child CLIs inherit them. --browser clears the browser path variables. sbb-test does not fall back when an explicit non-default backend fails. Limits: Undetectable is mock-only and an already running profile is an error; auto is unit-tested with a fake probe only; a signal or process.exit without safeShutdown can leave our context on an attached browser or an Undetectable profile running.
Open behaviour questions to settle before release: (1) --cdp-url is silently ignored with a launching backend. (2) SVG_BBOX_CDP_ALLOW_REMOTE=1 in the environment permits a remote host without the --cdp-allow-remote flag.
- 2026-12-10 Box 3: browser-backends 10/10 after c7f275e, then no Brave process and no new sbb-* or puppeteer profile dir (/tmp/svgbbox-verify/launch-sites.log). Stays open for the two behaviour questions to the user (remote opt-in via env var; --cdp-url with a launching backend).
- Both decisions implemented in f9a94c4. The user can still veto them.

## Decisions

- 2026-12-11 Decided by the main agent under the user's words 'you have my authorization to do everything you need. i trust you. so solve all issues.' after both questions stayed unanswered; the user can veto. (1) Only the typed --cdp-allow-remote permits a remote browser, not SVG_BBOX_CDP_ALLOW_REMOTE. (2) A typed --cdp-url with a backend that launches its own browser is an error.
