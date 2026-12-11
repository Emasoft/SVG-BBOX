---
trdd-id: KQNXEFDV
title: Hand-written flag parsers still swallow the next flag as a value
column: complete
status: archived
created: 2026-12-11T04:42:18+0100
updated: 2026-12-11T06:13:03+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-11T04:42:18+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Hand-written flag parsers still swallow the next flag as a value

TRDD-PWF4BUK9 fixed only the shared parsers in lib/cli-utils.cjs. Tools with their own argument loop (sbb-chrome-getbbox, sbb-chrome-extract, sbb-svg2png, possibly others) still take a following flag as the value, for example --allow-paths --quiet.

## Acceptance

- [x] Every hand-written parser rejects a value flag followed by another flag, with a test

## Approval log

- 2026-12-11T04:42:18+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-11T06:13:03+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Result

Fixed in f9a94c4, test tests/unit/hand-written-flag-values.test.js (23 cases).
