---
trdd-id: HOVRENBA
title: Replace the fixed 8 second font wait in sbb-compare
column: todo
status: tasked
created: 2026-12-10T10:21:12+0100
updated: 2026-12-10T10:34:05+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: refactor
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:21:12+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Replace the fixed 8 second font wait in sbb-compare

sbb-compare.cjs about line 1511 sleeps 8000 ms unconditionally. Wait for document.fonts.ready with that value as the cap, overridable by SVG_BBOX_FONT_TIMEOUT_MS. Keep the sleep if outputs cannot be shown equal.

## Acceptance

- [ ] Diff results are unchanged on fixtures with and without web fonts
- [ ] Median wall time before and after is recorded

## Approval log

- 2026-12-10T10:21:12+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
