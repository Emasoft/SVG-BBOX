---
trdd-id: TVYGQ1S2
title: Fix the six open Dependabot alerts in scripts/release/uv.lock
column: todo
status: tasked
created: 2026-12-13T01:22:34+0100
updated: 2026-12-13T01:22:34+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: security
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-13T01:22:34+0100
---

# Fix the six open Dependabot alerts in scripts/release/uv.lock

## Task

Six open Dependabot alerts, all in scripts/release/uv.lock (the Python release tool, not the npm package): semver (high, patched 3.1.3), certifi (critical, 2026.10.18), anyio (critical and medium, 4.14.2), pydantic-settings (medium, 2.14.2), idna (medium, 3.15). Upgrade only these packages in uv.lock with uv lock --upgrade-package, run the tool's own tests, commit the lock file alone.

## Acceptance

- [ ] uv.lock pins semver >= 3.1.3, certifi >= 2026.10.18, anyio >= 4.14.2, pydantic-settings >= 2.14.2, idna >= 3.15
- [ ] The release tool's tests pass
- [ ] After the push the six alerts show as fixed on GitHub

## Approval log

- 2026-12-13T01:22:34+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
