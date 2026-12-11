---
trdd-id: K315E61S
title: Fix documentation that does not match the code
column: complete
status: archived
created: 2026-12-10T10:21:01+0100
updated: 2026-12-11T02:01:18+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: docs
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:21:01+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Fix documentation that does not match the code

Verify each before editing: README svg-bbox install-browsers subcommand does not exist; absolute path examples against the current-directory-only input rule; sandbox claims in SECURITY.md while code passes --no-sandbox; API.md says Node 20 but engines is 24; --scale range is not validated; exit code tables; CONTRIBUTING link to DEVELOPING.md; tests/README.md file names; the Bun release age paragraph (the gate is off unless configured, and no environment variable for it was found in the docs read).

## Acceptance

- [x] Each listed mismatch is fixed or recorded as not a mismatch with the command that shows it
- [x] --scale out of range is rejected, with a test

## Approval log

- 2026-12-10T10:21:01+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-11T02:01:18+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Notes

- 2026-12-10 release.sh documentation audit (node scripts/docs-audit.cjs, not blocking): 6 CDN-path FAILs in README.md and INSTALL.md naming files with a trailing ')' (possibly the checker's parsing, unverified), 1 FAIL 'Could not find exports in SvgVisualBBox.js', and API.md documents a non-existent 'animate' option.
Done; evidence in reports_dev/svg-bbox-plan/docs-report.md. Main agent reran typecheck, lint, docs-audit (0 FAIL), sbb-svg2png and scale tests (54 passed).
