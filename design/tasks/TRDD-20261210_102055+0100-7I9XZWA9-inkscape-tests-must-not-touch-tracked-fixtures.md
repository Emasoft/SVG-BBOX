---
trdd-id: 7I9XZWA9
title: Inkscape tests must not touch tracked fixtures
column: human_review
status: tasked
created: 2026-12-10T10:20:55+0100
updated: 2026-12-11T04:05:18+0100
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
implementation-commits: [c8fb740]
---

# Inkscape tests must not touch tracked fixtures

tests/integration/sbb-inkscape-text2path.test.js about 239-251 writes into tests/fixtures and unlinks the tracked text-sample-paths.svg; use a temp dir. tests/integration/inkscape-path-flag.test.js about 30-33 still probes with inkscape --version and a 10 s timeout; use path-based detection, compare with the stash report.

## Acceptance

- [ ] A run of both files leaves git status unchanged and both pass

## Approval log

- 2026-12-10T10:20:55+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T11:18:01+0100 — column → dev by main-agent@svg-bbox.
- 2026-12-10T11:57:42+0100 — column → todo by main-agent@svg-bbox.

## Findings

- 2026-12-10 Stash 17 holds the detection fix for tests/integration/inkscape-path-flag.test.js about lines 30-41; see reports_dev/svg-bbox-plan/stash-reconciliation.md.
- 2026-12-10 Seen during the full baseline run: the tests delete the tracked tests/fixtures/text-sample-paths.svg and leave untracked tests/fixtures/text-sample-paths_1.svg and tests/fixtures/text-sample.svg. None of the three may change after the fix.
- 2026-12-10 Baseline: inkscape-extract (2 tests), inkscape-svg2png (1) and text2path overwrite (1) were killed by timeouts at load about 100; the text2path retry then fails because the earlier output file is still there. Re-run singly to separate slowness from a real hang.
- 2026-12-10 A direct Inkscape export of tests/fixtures/simple-rect.svg run alone finished in 7.7 s at load about 55, while the same export was killed after 360 s inside the full suite. Load alone does not explain it; treat it as a possible hang with concurrent Inkscape instances until a test shows otherwise.
- 2026-12-10 sbb-inkscape-svg2png.cjs run alone on the same file: success in 6.1 s. The hang appears only when the suite runs Inkscape tests concurrently; fix candidates are running those files serially or serializing Inkscape launches. Not yet reproduced with two parallel runs.
- 2026-12-10 User instruction, verbatim: "also disable testing for the inkscape tools and scripts. inkscape has become extremely slow to read due to 10000+ fonts i have on my mac that inkscape loads at the start, taking minutes to bevome responsive. unless inkscape is not already running, the inkscape related tests should be skipped." Read as: Inkscape tests run only when an Inkscape process is already running, otherwise they are skipped. The earlier test kills are consistent with this slow start.
- 2026-12-10 Correction: the 360 s durations were three attempts (retry x2) of about 120 s each, not one 360 s run.
- 2026-12-10 Gating committed in c8fb740 (37 passed, 30 skipped, no Inkscape launched). Still open: with Inkscape running the tests have never run; sbb-inkscape-extract.test.js still writes the tracked tests/fixtures/multi-objects.svg in beforeAll when the gate is on; some old inkscapeAvailable guards could report a pass without running.
- 2026-12-10 NEXT for this card (after the routing and CDP workers finish): move the multi-objects.svg write in sbb-inkscape-extract.test.js into its temp dir, fold the old inkscapeAvailable guards into the skip condition, and find the handle behind vitest's 'something prevents Vite server from exiting' seen in the Inkscape-files run. 3 cli-security tests now run only with Inkscape open.
- 2026-12-11 Fixture write moved to a temp dir, early-return guards removed, retry leftover fixed; committed. The gated tests have never run. Waiting for a run with Inkscape already open by the user: run the four sbb-inkscape/inkscape-path-flag files singly, then tick the box. Vite exit warning cause not found.
- 2026-12-11 The live run must also include tests/integration/cli-security.test.js (3 gated tests). The gated tests have not run since they were gated and changed. The globalTeardown finding on HYW6HHP5 is from a worker's text search, not yet verified.

## Notes

- 2026-12-10 From TRDD-NMBE4SZ7: the intermittent 'something prevents Vite server from exiting' warning is still unexplained (the helper cleanup in the shared test browser may or may not fix it). examples/*.cjs (not shipped) launch a browser without that cleanup.
