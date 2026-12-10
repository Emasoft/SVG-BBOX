---
trdd-id: ZFQUXM8M
title: Issue 7 setViewBoxOnObjects px margin yields Infinity
column: complete
status: archived
created: 2026-12-10T10:20:22+0100
updated: 2026-12-10T11:42:50+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:20:22+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
implementation-commits: [613690b]
---

# Issue 7 setViewBoxOnObjects px margin yields Infinity

SvgVisualBBox.js about 2245-2270: a px margin divides by rect.width over viewBox width, which can be zero, and em, mm, pt units silently give margin 0. Throw a descriptive error for a non-positive or non-finite scale, a zero viewBox width and unsupported units. Rebuild the min file. This is a behaviour change to note in the changelog.

## Acceptance

- [x] A test fails before the fix and passes after it
- [x] bun run typecheck and eslint on the changed files pass

## Approval log

- 2026-12-10T10:20:22+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T10:46:09+0100 — column → dev by main-agent@svg-bbox.
- 2026-12-10T11:42:50+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).
