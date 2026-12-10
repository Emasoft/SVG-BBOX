---
trdd-id: FIM7BBBG
title: Measure test coverage on the unchanged code
column: todo
status: tasked
created: 2026-12-10T10:50:13+0100
updated: 2026-12-10T10:50:19+0100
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
