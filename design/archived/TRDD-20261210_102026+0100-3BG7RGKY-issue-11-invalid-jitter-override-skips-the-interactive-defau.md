---
trdd-id: 3BG7RGKY
title: Issue 11 invalid jitter override skips the interactive default
column: complete
status: archived
created: 2026-12-10T10:20:26+0100
updated: 2026-12-10T14:24:37+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:20:26+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
implementation-commits: [2cca3f2]
---

# Issue 11 invalid jitter override skips the interactive default

lib/inkscape-utils.cjs about 94-116: an invalid override takes an empty branch and skips the interactive return. Warn once on stderr, then apply the documented default.

## Acceptance

- [x] A test fails before the fix and passes after it
- [x] bun run typecheck and eslint on the changed files pass

## Approval log

- 2026-12-10T10:20:26+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T14:24:37+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column todo).
