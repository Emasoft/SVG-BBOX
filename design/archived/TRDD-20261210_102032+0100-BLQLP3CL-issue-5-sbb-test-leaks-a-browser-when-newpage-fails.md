---
trdd-id: BLQLP3CL
title: Issue 5 sbb-test leaks a browser when newPage fails
column: complete
status: archived
created: 2026-12-10T10:20:32+0100
updated: 2026-12-10T13:22:00+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:20:32+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
implementation-commits: [40c40fe]
---

# Issue 5 sbb-test leaks a browser when newPage fails

sbb-test.cjs about line 429: newPage is called outside the try. Move it inside; safeShutdown already tolerates null. Test with a stubbed failing newPage.

## Acceptance

- [x] A test fails before the fix and passes after it
- [x] bun run typecheck and eslint on the changed files pass

## Approval log

- 2026-12-10T10:20:32+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T11:55:24+0100 — column → dev by main-agent@svg-bbox.
- 2026-12-10T13:22:00+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).
