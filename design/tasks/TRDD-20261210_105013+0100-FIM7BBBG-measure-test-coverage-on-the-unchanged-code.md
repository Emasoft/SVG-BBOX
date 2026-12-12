---
trdd-id: FIM7BBBG
title: Measure test coverage on the unchanged code
column: todo
status: tasked
created: 2026-12-10T10:50:13+0100
updated: 2026-12-13T00:04:45+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: audit
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:50:13+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Measure test coverage on the unchanged code

## Task

The baseline run printed no coverage table because tests failed, so no coverage figure exists. Once the code workers are idle, run vitest with --coverage --coverage.reportOnFailure=true on a disposable copy of commit f6fbc7e (not the working tree: some tests delete tracked fixtures), with a temporary HOME cache so nothing downloads into the real one. Record totals and the weakest files.

## Acceptance

- [ ] Statement, branch and function coverage of f6fbc7e are recorded in this card
- [ ] The disposable copy is removed

## Approval log

- 2026-12-10T10:50:13+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Progress note

2026-12-13: not the card's acceptance. A full run with --coverage.reportOnFailure=true was made on the working tree at HEAD 8b987c1 (not a disposable copy of f6fbc7e): 62 files passed, 1005 tests passed, 85 skipped, all-files lines 26.83%, statements 26.95%, branches 19.59%, functions 38.52%. Log (gitignored): reports_dev/svg-bbox-plan/coverage-head-8b987c1-run2.log. A first run at the same HEAD failed one test under host load 96 and wrote no table. The 25.08% quoted earlier in the session is in no saved log. Boxes stay unticked: the figures are for 8b987c1, not f6fbc7e, and no disposable copy was used.
