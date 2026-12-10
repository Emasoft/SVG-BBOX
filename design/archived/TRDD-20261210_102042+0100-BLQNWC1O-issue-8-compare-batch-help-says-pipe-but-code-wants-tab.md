---
trdd-id: BLQNWC1O
title: Issue 8 compare batch help says pipe but code wants tab
column: complete
status: archived
created: 2026-12-10T10:20:42+0100
updated: 2026-12-10T14:24:47+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: docs
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:20:42+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
implementation-commits: [2cca3f2]
---

# Issue 8 compare batch help says pipe but code wants tab

sbb-compare.cjs help about lines 476-480 says pipe separated; the parser about line 646 splits on tab. Fix the help. Also the help EXIT CODES block says 0 success and 1 error, but the code exits 0 identical, 1 differ, 2 error.

## Acceptance

- [x] Help text says tab and lists the real exit codes, asserted by a test

## Approval log

- 2026-12-10T10:20:42+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T14:24:47+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column todo).

## Notes

Correction: the CLI exits 1 on errors, not 2 (getExitCode overrides the COMPARISON_ERROR set in main). Help documents the measured codes.
