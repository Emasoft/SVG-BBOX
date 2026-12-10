---
trdd-id: Y6QIUEO0
title: Issue 6 README require.resolve points at the wrong file
column: complete
status: archived
created: 2026-12-10T10:20:37+0100
updated: 2026-12-10T14:24:55+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:20:37+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
implementation-commits: [2cca3f2]
---

# Issue 6 README require.resolve points at the wrong file

package.json exports has no subpath for the browser UMD file, so require.resolve('svg-bbox') returns the Node entry. Add ./umd to exports pointing at SvgVisualBBox.js; fix README about lines 855, 929, 1102 and the message in SvgVisualBBox.cjs about line 79.

## Acceptance

- [x] After installing the packed tarball in a temp dir, require.resolve('svg-bbox/umd') ends in SvgVisualBBox.js
- [x] No doc still tells users to use require.resolve('svg-bbox') for the browser file

## Approval log

- 2026-12-10T10:20:37+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T14:24:55+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column todo).
