---
trdd-id: NMBE4SZ7
title: CLI can save its result and never exit
column: complete
status: archived
created: 2026-12-10T17:06:12+0100
updated: 2026-12-10T19:12:52+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T17:06:12+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
implementation-commits: [0815788, a056275, c7f275e]
---

# CLI can save its result and never exit

Release blocker. Found 2026-12-10, present before the backend work (HEAD 607ac13).

With the default puppeteer backend and Brave under heavy load, sbb-getbbox a.svg --json saves the JSON and the node process never exits. Same load, side by side: HEAD hung in 6 of 12 runs, the working tree in 6 of 12. All 12 dumps showed two pipe handles keeping node alive. Orphaned Brave NetworkService helpers (ppid 1) were found with their profile dir already removed. Inferred, not proven, that they hold the browser pipes. Not tested at normal load. Evidence in reports_dev/svg-bbox-plan/backends-report.md.

## Acceptance

- [x] The cause is identified from evidence, not inferred
- [x] A repeat run of at least 20 sbb-getbbox calls under load has no hang
- [x] No orphaned browser helper process remains after those runs

## Approval log

- 2026-12-10T17:06:12+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T17:13:50+0100 — column → dev by main-agent@svg-bbox.
- 2026-12-10T19:12:52+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Notes

The 6/12 baseline was today's HEAD 607ac13, which already has the detection, routing and CDP commits. Still to check against release f6fbc7e. Dumps copied to reports_dev/svg-bbox-plan/hang-ab.
- 2026-12-10 Cause: an orphaned Brave utility helper held node's stdout/stderr pipes (lsof on a natural hang). Fixed in 0815788, test helpers in a056275 and c7f275e. Discriminating proof is tests/unit/browser-orphan-helpers.test.js (red then green) and an induced frozen-helper run; the 20 clean natural runs (worker log) are weak alone. Release 1.3.1 hangs too. Open: the intermittent Vite exit warning is not proven to share this cause; examples/*.cjs (not shipped) launch without the cleanup.
