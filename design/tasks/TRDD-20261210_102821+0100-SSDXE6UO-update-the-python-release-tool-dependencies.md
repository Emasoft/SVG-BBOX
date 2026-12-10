---
trdd-id: SSDXE6UO
title: Update the Python release tool dependencies
column: todo
status: tasked
created: 2026-12-10T10:28:21+0100
updated: 2026-12-10T10:34:22+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: security
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:28:21+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Update the Python release tool dependencies

scripts/release: pytest 9.0.3 and python-dotenv 1.2.2 (content of Dependabot PR 4), pytest requirement >=9.0.3, then uv lock. Do not merge the PR on GitHub.

## Acceptance

- [ ] uv lock succeeds and the release tool tests pass

## Approval log

- 2026-12-10T10:28:21+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
