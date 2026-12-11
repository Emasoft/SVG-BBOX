---
trdd-id: N2FJ8VX7
title: sbb-chrome-extract batch mode exits 0 when entries fail
column: complete
status: archived
created: 2026-12-11T03:00:53+0100
updated: 2026-12-11T03:59:28+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-11T03:00:53+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# sbb-chrome-extract batch mode exits 0 when entries fail

Found while fixing TRDD-I150R53Z: sbb-chrome-extract --batch exits 0 even when entries fail or are rejected by the path rule.

## Acceptance

- [x] A batch with a failing entry exits non-zero after processing the other entries, with a test

## Approval log

- 2026-12-11T03:00:53+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-11T03:59:28+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Notes

Fixed; main agent reran sbb-chrome-path-rule (17 passed). README sentence commits with TRDD-HOVRENBA changes.
