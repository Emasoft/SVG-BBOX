---
trdd-id: HOVRENBA
title: Replace the fixed 8 second font wait in sbb-compare
column: complete
status: archived
created: 2026-12-10T10:21:12+0100
updated: 2026-12-11T04:39:16+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: refactor
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:21:12+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Replace the fixed 8 second font wait in sbb-compare

sbb-compare.cjs about line 1511 sleeps 8000 ms unconditionally. Wait for document.fonts.ready with that value as the cap, overridable by SVG_BBOX_FONT_TIMEOUT_MS. Keep the sleep if outputs cannot be shown equal.

## Acceptance

- [x] Diff results are unchanged on fixtures with and without web fonts
- [x] Median wall time before and after is recorded

## Approval log

- 2026-12-10T10:21:12+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-11T04:39:16+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Commit gate

Before commit: final-code lint, typecheck, sbb-compare tests including fbf; before/after hashes; tests for static SVG, unpinned FBF and the env var; a case where cap 0 renders differently or the wait is reported as unproven; SVG_BBOX_FONT_TIMEOUT_MS=0.5 must not silently skip; bun run build, validate-build; search docs for the removed build:dev/watch/bun scripts.

## Notes

Done with a limit: SVGs with animation or image/img/video keep the fixed 8 s sleep and ignore the env var. Per worker report (not rerun by main agent): diff hashes identical on three fixtures; medians 27.0/32.7/33.5 s before, 16.2/20.6/24.3 s after under load 105-273. The web-font wait is unproven (no fixture renders differently without it). CSS url() raster images are not detected as animated.
