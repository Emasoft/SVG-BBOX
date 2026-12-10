---
trdd-id: DMFM95Z5
title: Reconcile the old auto-backup stashes
column: complete
status: archived
created: 2026-12-10T10:04:05+0100
updated: 2026-12-10T10:40:16+0100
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

- [x] A keep or irrelevant table per examined stash is saved under reports_dev/svg-bbox-plan/
- [x] git stash list still shows 22 entries

## Approval log

- 2026-12-10T10:04:05+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T10:06:20+0100 — column → dev by main-agent@svg-bbox.
- 2026-12-10T10:40:16+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Findings

- 2026-12-10 Tracked changes: stash 17 useful (inkscape test detection), 14 and 15 already in HEAD, 3, 12 and 21 not adopted (21 holds an unmerged --mode full behaviour change). Untracked files inside stashes 15 and 17 were not read. All 22 kept.
