---
trdd-id: NVV8R1VE
title: Issue 12 svg2png overwrites its own JPG output
column: complete
status: archived
created: 2026-12-10T10:20:10+0100
updated: 2026-12-10T14:24:24+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:20:10+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
implementation-commits: [a3d6b88]
---

# Issue 12 svg2png overwrites its own JPG output

sbb-svg2png.cjs about line 1424: when the output ends in .jpg or .jpeg the intermediate PNG path equals the output path, so sharp reads and writes the same file, and --delete-png-after deletes the JPG. Write the PNG to a separate temp path, convert, remove it. Test JPEG magic bytes FF D8 FF, uppercase extension, existing output file.

## Acceptance

- [x] A test fails before the fix and passes after it
- [x] bun run typecheck and eslint on the changed files pass

## Approval log

- 2026-12-10T10:20:10+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T14:24:24+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column todo).
