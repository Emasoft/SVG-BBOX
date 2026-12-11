---
trdd-id: DIRSYN6U
title: Make build scripts and timeout configs consistent
column: complete
status: archived
created: 2026-12-10T10:21:07+0100
updated: 2026-12-11T04:39:15+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: refactor
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:21:07+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Make build scripts and timeout configs consistent

build.js calls Bun.build under a do-not-use comment while package.json scripts still point at it. config/timeouts.js and config/timeouts.cjs disagree (TEST_TIMEOUT_MS 240000 and 120000; the js value is the effective one for tests). Comments say 120s next to 300000.

## Acceptance

- [x] Both timeout files agree and no package script runs a file marked unused
- [x] bun run build passes

## Approval log

- 2026-12-10T10:21:07+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-11T04:39:15+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Notes

Done. Build and validate-build run by the worker, min.js byte-identical; main agent reran typecheck and lint, and found no reference to the removed scripts outside design/. Left: PIPELINE.md still lists npm audit as the security step.
