---
trdd-id: TMEP3LQU
title: Harden and update the GitHub workflows
column: todo
status: tasked
created: 2026-12-10T10:28:23+0100
updated: 2026-12-10T10:34:27+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: infra
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:28:23+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Harden and update the GitHub workflows

Latest action versions looked up with gh api at execution time; third-party actions pinned to commit SHAs; top-level permissions in ci.yml; keep job names (they are required status checks); Node and Bun versions identical in both workflows; publish.yml fails when the tag differs from package.json.

## Acceptance

- [ ] CI is green on the rehearsal branch with unchanged required check names

## Approval log

- 2026-12-10T10:28:23+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
