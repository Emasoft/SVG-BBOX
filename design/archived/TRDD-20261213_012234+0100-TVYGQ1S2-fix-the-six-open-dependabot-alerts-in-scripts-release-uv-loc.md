---
trdd-id: TVYGQ1S2
title: Fix the six open Dependabot alerts in scripts/release/uv.lock
column: complete
status: archived
created: 2026-12-13T01:22:34+0100
updated: 2026-12-13T05:07:04+0100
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

- [x] uv.lock pins semver >= 3.1.3, certifi >= 2026.10.18, anyio >= 4.14.2, pydantic-settings >= 2.14.2, idna >= 3.15
- [x] The release tool's tests pass
- [x] After the push the six alerts show as fixed on GitHub
Evidence 2026-12-13: boxes 1 and 2 ticked from uv.lock at d56d48b (semver 3.2.1, certifi 2026.11.20, anyio 4.16.0, idna 3.22, pydantic-settings 2.15.0 for python < 3.11 and 2.16.4 for >= 3.11) and the tool tests (188 passed on Python 3.12 only; the python < 3.11 branch was not run). Box 3 stays open until GitHub shows the six alerts as fixed.
Evidence 2026-12-13 (box 3): gh api dependabot/alerts shows 0 open; alerts 8-13 (idna, pydantic-settings, anyio x2, certifi, semver) have fixed_at 2026-12-13T00:34:54Z/55Z, right after the push of d56d48b. The python < 3.11 lock branch is still untested.

## Approval log

- 2026-12-13T01:22:34+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-13T05:07:04+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column todo).
