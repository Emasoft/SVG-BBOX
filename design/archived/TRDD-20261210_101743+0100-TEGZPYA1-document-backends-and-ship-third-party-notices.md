---
trdd-id: TEGZPYA1
title: Document backends and ship third-party notices
column: complete
status: archived
created: 2026-12-10T10:17:43+0100
updated: 2026-12-11T02:01:13+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: docs
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:17:43+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Document backends and ship third-party notices

## Task

Do after the backends card. README, API.md, INSTALL.md: browser detection and backends. THIRD_PARTY_NOTICES.md with the MIT notices of chromium-cdp-mcp (contributors, 2026) and Undetectable-browser-MCP (Undetectable, 2026), listed in package.json files. Mark the undetectable backend as tested only against a mock.

## Acceptance

- [x] npm pack --dry-run lists THIRD_PARTY_NOTICES.md and lib/cdp-direct.cjs
- [x] Every flag and variable in the code appears in the docs

## Approval log

- 2026-12-10T10:17:43+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-11T02:01:13+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).
