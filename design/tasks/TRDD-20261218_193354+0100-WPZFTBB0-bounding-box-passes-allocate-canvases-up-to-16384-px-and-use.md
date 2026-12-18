---
trdd-id: WPZFTBB0
title: Bounding box passes allocate canvases up to 16384 px and use gigabytes
column: todo
status: tasked
created: 2026-12-18T19:33:54+0100
updated: 2026-12-18T19:33:54+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-18T19:33:54+0100
---

# Bounding box passes allocate canvases up to 16384 px and use gigabytes

Each pass rasterizes the whole viewBox at up to 24 px per unit, clamped to 16384 px per side. Measured 2026-12-18: with GPU canvases four test files exceeded 8192 MB of summed RSS (measured with the later-removed canvas resize). Tried and rejected: willReadFrequently (drop-shadow measured up to 2.7 units tighter) and resizing the canvas after read-back (no measurable saving). Acceptance: peak memory measured before and after, and identical bbox values on the fixtures.

- [ ] Peak memory per bbox call measured
- [ ] A fix lowers it with identical values on the fixtures

## Approval log

- 2026-12-18T19:33:54+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
