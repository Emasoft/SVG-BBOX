---
trdd-id: D8X7HGBW
title: Review the remaining bug scanner findings
column: todo
status: tasked
created: 2026-12-10T10:28:28+0100
updated: 2026-12-13T05:54:55+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: audit
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:28:28+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Review the remaining bug scanner findings

After the pipeline repair. Re-run ubs read-only and compare with 3 critical, 1558 warnings (two eslint config hits are false positives). Fix local-in-sh in scripts/hooks.

## Acceptance

- [x] No new critical finding, remaining ones explained

## Approval log

- 2026-12-10T10:28:28+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Findings

- 2026-12-10 ubs on the whole project while workers were editing: 340 files, 1 critical (scripts/release.sh:3521 eval), 1611 warnings, 5855 info. Earlier baseline: 3 critical, 1558 warnings, 5732 info. Report reports_dev/ubs/full.txt
- 2026-12-12 ubs on the project files only (excluded reports_dev, docs_dev, scripts_dev, tests_dev, samples_dev, .claude, .tldr, .janitor, coverage and report folders; the report shows no excluded paths), HEAD 9476695: 194 files, 0 critical, 1787 warnings, 7016 info, 415 s, report reports_dev/ubs/own-2026-12-12.txt. Baseline 2026-12-10 was 1 critical (scripts/release.sh:3521 eval), 1693 warnings on 359 files; that eval is gone. A first scan that also read my scratch copies reported 9 critical in 628 files; those came from scratch paths, not project files (the new scan has none). The warnings were not read. Still open from the card text: local in sh hooks (scripts/hooks/pre-commit and pre-push still warn SC3043 under #!/bin/sh), not fixed.
- 2026-12-12 Correction: my note of the same day said scripts/hooks/pre-commit and pre-push still warn SC3043. I had read neither file; the SC3043 lines I saw belonged to a scratch copy. Read now: pre-commit has no local (its warnings are SC3023, a file descriptor above 9, and SC2064, a double-quoted trap; left as is). pre-push had local in show_time; fixed in the commit that follows this note's parent. The first scan's 9 critical findings were not located; they are absent from the project-files-only scan. That scan had 194 files; the 2026-12-10 baseline covered 359 with different scope.
- 2026-12-13 Fixed the low item (two target=_blank links without rel in the HTML report) in e2abc6e, test first (the new case in tests/integration/sbb-compare-html-escaping.test.js failed on the missing rel, passes now; the file passes 6/6). The test covers the default compare report only. ubs on scripts/release.sh, lib/chrome-pool.cjs and sbb-getbbox.cjs (the files changed since the 2026-12-12 scan): 0 critical, warnings not read. That is a three-file scan, not the project-wide baseline; the card stays open because the 1787 warnings of the project-wide scan were never read.

## Notes

2026-12-10 UBS 5.5.26 full scan of the working tree: 359 files, 1 critical (scripts/release.sh:3521 eval, covered by VI6L3429), 1693 warnings, 6653 info. Files changed since f6fbc7e: 48 files, 0 critical, 688 warnings. Low item seen: sbb-compare.cjs 2311 and 2341 write target=_blank links without rel=noopener in the HTML report. Not read: console, fs-sync, division, index arithmetic, DOM query, JSON.parse, random and block-function warnings.
