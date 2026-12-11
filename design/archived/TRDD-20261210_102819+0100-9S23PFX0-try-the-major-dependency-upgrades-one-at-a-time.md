---
trdd-id: 9S23PFX0
title: Try the major dependency upgrades one at a time
column: complete
status: archived
created: 2026-12-10T10:28:19+0100
updated: 2026-12-11T08:52:18+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: infra
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:28:19+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Try the major dependency upgrades one at a time

After the backends card. Each alone, reverted if not green: vitest 5 with @vitest/ui and coverage-v8, puppeteer 26 (breaking notes: extension api, keyboard Shift, click behaviour), jsdom 31 (devDependency, needs node 24.15; do not change engines), TypeScript 7. eslint 10 stays deferred while eslint-plugin-vitest caps at eslint 9. Keep @types/node on the Node 24 or 25 line.

## Acceptance

- [x] Each upgrade is committed green or recorded as deferred with the failure

## Approval log

- 2026-12-10T10:28:19+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-11T08:52:18+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column todo).

## Result

vitest 5.1.2 committed (07958a9). jsdom 31 deferred: needs Node ^24.15.0, engines is >=24.0.0. TypeScript 7 deferred: it no longer parses the JSDoc function(...) types, and pngjs typing fails (cause not found). eslint 10 deferred: eslint-plugin-vitest 0.5.4 caps at eslint 9. puppeteer 26 was done earlier. Report reports_dev/svg-bbox-plan/major-upgrades-report.md.
