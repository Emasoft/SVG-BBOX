---
trdd-id: XS99E2B9
title: Update safe minor dependency versions
column: complete
status: archived
created: 2026-12-10T10:28:17+0100
updated: 2026-12-11T07:16:41+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: infra
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:28:17+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Update safe minor dependency versions

After the security bumps. One commit per package: playwright, @types/bun, prettier (commit reformatting separately), terser, chrome-launcher, eslint-config-prettier.

## Acceptance

- [x] lint, typecheck and affected tests pass after each

## Approval log

- 2026-12-10T10:28:17+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-11T07:16:41+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column todo).

## Result

chrome-launcher 1.2.3, terser 5.51.4, eslint-config-prettier 10.1.9, @playwright/test 1.65.2, prettier 3.10.2 (reformat separate), commits 6c376cb to 1362411, each after a frozen-lockfile install. @types/bun stays 1.3.6: 1.4.5 fails typecheck on process.on overloads (cause inferred from the errors). Report reports_dev/svg-bbox-plan/minor-bumps-report.md.
