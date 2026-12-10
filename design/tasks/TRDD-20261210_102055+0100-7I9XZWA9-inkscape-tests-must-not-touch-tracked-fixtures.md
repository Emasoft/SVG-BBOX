---
trdd-id: 7I9XZWA9
title: Inkscape tests must not touch tracked fixtures
column: todo
status: tasked
created: 2026-12-10T10:20:55+0100
updated: 2026-12-10T10:50:29+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:20:55+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Inkscape tests must not touch tracked fixtures

tests/integration/sbb-inkscape-text2path.test.js about 239-251 writes into tests/fixtures and unlinks the tracked text-sample-paths.svg; use a temp dir. tests/integration/inkscape-path-flag.test.js about 30-33 still probes with inkscape --version and a 10 s timeout; use path-based detection, compare with the stash report.

## Acceptance

- [ ] A run of both files leaves git status unchanged and both pass

## Approval log

- 2026-12-10T10:20:55+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Findings

- 2026-12-10 Stash 17 holds the detection fix for tests/integration/inkscape-path-flag.test.js about lines 30-41; see reports_dev/svg-bbox-plan/stash-reconciliation.md.
- 2026-12-10 Seen during the full baseline run: the tests delete the tracked tests/fixtures/text-sample-paths.svg and leave untracked tests/fixtures/text-sample-paths_1.svg and tests/fixtures/text-sample.svg. None of the three may change after the fix.
- 2026-12-10 Baseline: inkscape-extract (2 tests), inkscape-svg2png (1) and text2path overwrite (1) were killed by timeouts at load about 100; the text2path retry then fails because the earlier output file is still there. Re-run singly to separate slowness from a real hang.
- 2026-12-10 A direct Inkscape export of tests/fixtures/simple-rect.svg run alone finished in 7.7 s at load about 55, while the same export was killed after 360 s inside the full suite. Load alone does not explain it; treat it as a possible hang with concurrent Inkscape instances until a test shows otherwise.
- 2026-12-10 sbb-inkscape-svg2png.cjs run alone on the same file: success in 6.1 s. The hang appears only when the suite runs Inkscape tests concurrently; fix candidates are running those files serially or serializing Inkscape launches. Not yet reproduced with two parallel runs.
