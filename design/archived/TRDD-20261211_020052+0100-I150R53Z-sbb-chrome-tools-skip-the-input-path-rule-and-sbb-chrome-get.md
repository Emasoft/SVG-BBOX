---
trdd-id: I150R53Z
title: sbb-chrome tools skip the input path rule and sbb-chrome-getbbox exits 0 on failure
column: complete
status: archived
created: 2026-12-11T02:00:52+0100
updated: 2026-12-11T03:00:21+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-11T02:00:52+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# sbb-chrome tools skip the input path rule and sbb-chrome-getbbox exits 0 on failure

Measured by the docs worker (reports_dev/svg-bbox-plan/docs-report.md item 3), not yet re-verified: sbb-chrome-getbbox and sbb-chrome-extract read files outside the working directory, unlike the other tools; sbb-chrome-getbbox exits 0 when a file fails.

## Acceptance

- [x] Both tools reject an input outside the allowed directories, with a test
- [x] sbb-chrome-getbbox exits non-zero when a file fails, with a test

## Approval log

- 2026-12-11T02:00:52+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-11T03:00:21+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Notes

Done. Main agent reran sbb-chrome-path-rule and cdp-direct (44 passed), typecheck, lint. Evidence: reports_dev/svg-bbox-plan/chrome-cdp-report.md.
