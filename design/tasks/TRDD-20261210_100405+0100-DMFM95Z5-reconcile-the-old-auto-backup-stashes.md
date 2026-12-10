---
trdd-id: DMFM95Z5
title: Reconcile the old auto-backup stashes
column: todo
status: tasked
created: 2026-12-10T10:04:05+0100
updated: 2026-12-10T10:04:28+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: audit
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:04:05+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: npt
---

# Reconcile the old auto-backup stashes

## Task

22 auto-backup-checkout stashes exist. Report for the relevant ones (3, 12, 14, 15, 17, 21) whether their own changes (diff of stash parent to stash) are already in HEAD. Drop nothing.

## Acceptance

- [ ] A keep or irrelevant table per examined stash is saved under reports_dev/svg-bbox-plan/
- [ ] git stash list still shows 22 entries

## Approval log

- 2026-12-10T10:04:05+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
