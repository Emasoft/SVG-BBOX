---
trdd-id: PWF4BUK9
title: A flag that needs a value swallows the next flag as its value
column: complete
status: archived
created: 2026-12-10T18:07:08+0100
updated: 2026-12-11T00:00:41+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T18:07:08+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# A flag that needs a value swallows the next flag as its value

createModeArgParser in lib/cli-utils.cjs (about line 930) only rejects a value flag when it is the last argument. sbb-compare a.svg b.svg --out-diff --headless takes --headless as the output path and fails with Invalid file extension, so the headless flag is lost (seen in reports_dev/svg-bbox-plan/exit-red-sbb-compare-exit-codes.log). A trailing --out-diff is rejected correctly. Check createArgParser too. Keep negative numbers and a lone dash working as values.

## Acceptance

- [x] A value flag followed by another flag is rejected with Missing value for flag, asserted by a test that fails before the fix
- [x] Negative numbers and a lone dash are still accepted as values

## Approval log

- 2026-12-10T18:07:08+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-11T00:00:41+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Notes

Reproduced 2026-12-10: sbb-compare rect.svg rect.svg --no-html --out-diff --headless exits 2 with 'Invalid file extension. Expected: .png'.
Fixed in b951b88. Changelog: sbb-getbbox --filter now rejects a regex starting with a dash. A mode flag reports Missing value for mode flag.
