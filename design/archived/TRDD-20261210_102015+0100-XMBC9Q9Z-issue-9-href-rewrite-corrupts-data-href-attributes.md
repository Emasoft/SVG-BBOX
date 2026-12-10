---
trdd-id: XMBC9Q9Z
title: Issue 9 href rewrite corrupts data-href attributes
column: complete
status: archived
created: 2026-12-10T10:20:15+0100
updated: 2026-12-10T11:42:48+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:20:15+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
implementation-commits: [613690b]
---

# Issue 9 href rewrite corrupts data-href attributes

lib/fbf.cjs about lines 289-315, SvgVisualBBox.js about 2626-2648: the regex word boundary matches data-href. Use a lookbehind such as /(?<![\w:.-])href\s*=\s*(["'])[^"']*\1/i and the same for xlink:href. Do not consume the preceding space. Regenerate SvgVisualBBox.min.js with bun run build and scripts/validate-build.cjs. Run tests/integration/fbf-cross-runtime.test.js.

## Acceptance

- [x] A test fails before the fix and passes after it
- [x] bun run typecheck and eslint on the changed files pass

## Approval log

- 2026-12-10T10:20:15+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T10:46:09+0100 — column → dev by main-agent@svg-bbox.
- 2026-12-10T11:42:48+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).
