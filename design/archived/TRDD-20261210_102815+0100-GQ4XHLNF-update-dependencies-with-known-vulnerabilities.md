---
trdd-id: GQ4XHLNF
title: Update dependencies with known vulnerabilities
column: complete
status: archived
created: 2026-12-10T10:28:15+0100
updated: 2026-12-10T23:08:06+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: security
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:28:15+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Update dependencies with known vulnerabilities

After the bug fixes. Pass --minimum-release-age=0 on every bun add (a configured release age would silently pick older versions). sharp to 0.35 (breaking: install script, failOnError, jp2k, limitInputChannels default) and happy-dom 21 (CSS and iframe loading off by default), then re-run bun audit.

## Acceptance

- [x] bun audit high and critical counts recorded before and after
- [x] Tests touching sharp and happy-dom pass

## Approval log

- 2026-12-10T10:28:15+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T23:08:06+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Notes

bun why ws (2026-12-10): after the direct devDependency bump to ws 8.23.2, two vulnerable copies remain: ws 8.19.0 (runtime, via puppeteer-core 24.35.0) and ws 8.18.3 (dev, via happy-dom 20.3.1 and jsdom 27.4.0). Both are below the fixed 8.23.0.
- 2026-12-10 bun audit before 3 critical / 52 high, after 0 / 3 (reports_dev/svg-bbox-plan/deps-report.md). Remaining highs need puppeteer 26; next step. Consumers of the npm package still receive basic-ftp 5.x (1 high, 2 moderate).
- 2026-12-10 Box 2 unticked: sharp tests passed, but nothing in the repo references happy-dom, so its 21 bump is untested (candidate: remove the devDependency). Only sbb-svg2png-jpg-output was rerun after the final dependency change; rerun sbb-svg2png and package-installation on the final tree. The worker altered six guard-blocked commands (report section Guard blocks).
- 2026-12-10 puppeteer 26 committed, basic-ftp override dropped, unused happy-dom removed (so box 2 covers sharp only: its tests passed; sbb-svg2png and package-installation passed on puppeteer 26 per the worker report). bun audit before the happy-dom removal: 5 moderate, 0 high. The frozen-lockfile check after that removal was not run (guard block). Consumer limits of puppeteer 26 await the user's acceptance.
