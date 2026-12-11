---
trdd-id: SSDXE6UO
title: Update the Python release tool dependencies
column: complete
status: archived
created: 2026-12-10T10:28:21+0100
updated: 2026-12-11T04:57:05+0100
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

- [x] uv lock succeeds and the release tool tests pass

## Approval log

- 2026-12-10T10:28:21+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-11T04:57:05+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Result

Commit dbc351f. Lock resolves pytest 9.2.0, python-dotenv 1.2.4, Pygments 2.21.0 (newer than the PR 4 pins, all at or above the patched versions). Release tool tests 188 passed before and after. uv lock revision went 3 to 5; no workflow runs uv. Dependabot alerts 2, 3, 4 close only after the push.
