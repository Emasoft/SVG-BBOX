---
trdd-id: F8FJ8X9A
title: Issue 10 fix-viewbox derives sizes from percent values
column: complete
status: archived
created: 2026-12-10T10:20:48+0100
updated: 2026-12-10T14:24:30+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:20:48+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
implementation-commits: [a3d6b88]
---

# Issue 10 fix-viewbox derives sizes from percent values

sbb-fix-viewbox.cjs about 651-727: a width of 100% is parsed as 100 to derive the missing height. Skip the derivation when the other dimension is a percentage; handle both force and non-force paths and units such as mm.

## Acceptance

- [x] A test fails before the fix and passes after it
- [x] bun run typecheck and eslint on the changed files pass

## Approval log

- 2026-12-10T10:20:48+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T14:24:30+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column todo).
