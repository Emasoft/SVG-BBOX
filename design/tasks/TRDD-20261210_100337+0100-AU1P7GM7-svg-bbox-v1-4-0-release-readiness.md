---
trdd-id: AU1P7GM7
title: SVG-BBOX v1.4.0 release readiness
column: backburner
status: tasked
created: 2026-12-10T10:03:37+0100
updated: 2026-12-18T19:50:55+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: feature
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:03:37+0100
npt: [V999SULO, ZO4NS1G0, DMFM95Z5, 8G833VWR]
eht: [63912HMN, 60I023AM, 3V6OJ74R, UD8U4WOC, TEGZPYA1, NVV8R1VE, XMBC9Q9Z, ZFQUXM8M, 3BG7RGKY, BLQLP3CL, Y6QIUEO0, BLQNWC1O, F8FJ8X9A, 7I9XZWA9, K315E61S, DIRSYN6U, HOVRENBA, GQ4XHLNF, XS99E2B9, 9S23PFX0, SSDXE6UO, TMEP3LQU, VI6L3429, D8X7HGBW, 6HB0TI93, HYW6HHP5, VADHXESI, FIM7BBBG, D4UTV1G9, NMBE4SZ7, BUF8WL6K, 35TMIRXG, PWF4BUK9, I150R53Z, N2FJ8VX7, KQNXEFDV]
---

# SVG-BBOX v1.4.0 release readiness

## ⏵ STATE — READ THIS FIRST ON RESUME (authoritative; supersedes the body) — 2026-12-18

- 2026-12-18 (supersedes every NEXT below): 1.4.0 is published on GitHub and npm from commit 7911caa (npm gitHead, attestations). The local v1.4.0 tag was moved from 652309e to 7911caa; the old annotated tag object 80c2153 is kept at refs/backup/v1.4.0-local. Issues 5 to 12 are closed, no open Dependabot alert. The user approved on 2026-12-18: full suite under the 4096 MB cap, then, only if it passes, release.sh patch --yes (1.4.1). User answer 2026-12-18, verbatim: "Push, check CI (Recommended)". Pushed 39c58c9; CI passed all 8 jobs on it. 39c58c9 kept the canvas on the CPU, which measured the drop-shadow fixture up to 2.7 units tighter; reverted (72892ad, 8b995f4), so the minified bundle is identical to 1.4.0. The test browser now keeps canvases off the GPU (36c5e09, SBB_TEST_GPU=1 undoes it).
- Not in any release: the sbb-getbbox and sbb-compare link fixes, release-script fixes, dev dependencies and test changes. Commits after 39c58c9 are unpushed and have not run in CI.
- 2026-12-18 single full run killed by the 4096 MB cap (4383 MB, exit 137). User answer, verbatim: "Stop, no release (Recommended)". Nothing further is pushed or published. NEXT: none until the user asks. Later the same day, user answer, verbatim: "Push and check CI (Recommended)". Pushed main at 0fc2cd5, no publish.

- Plan approved by the user on 2026-12-10. Execution started at Phase 0.
- Done: interrupted tree restored (stray svg-bbox self-dependency removed, fixture restored). Backup: reports_dev/svg-bbox-plan/interrupted-tree.patch (gitignored).
- NEXT ACTION: credential ignore rules, stash report, then prove Brave drives the CLIs. Create the remaining cards only after that gate.
- Workers get card text, not the plan file.
- Gotcha: on the development machine a global git core.hooksPath shadows .git/hooks, so the repo pre-commit and pre-push hooks never run. The full test suite must be run by hand before a push.
- Gotcha: vitest globalSetup launches a browser for every run, so export SVG_BBOX_BROWSER_PATH and SVG_BBOX_SKIP_BROWSER_DOWNLOAD=1 until autodetection lands.
- 2026-12-10 Browser precedence changed after review (supersedes Reconciled decisions): SVG_BBOX_BROWSER_PATH, PUPPETEER_EXECUTABLE_PATH, SVG_BBOX_BROWSER, Puppeteer bundled, CHROME_PATH, CHROME_BIN, system, Playwright cache. Reviewer concern, unverified: CI runners may set CHROME_BIN.
- 2026-12-10 NEXT (supersedes the first NEXT ACTION above): done = Phase 0, baseline, issues 9/7 (613690b), detection (65c8508; card 63912HMN waits only for full lint). Running = Inkscape test gating (7I9XZWA9). Then = card 60I023AM, CDP cards 3V6OJ74R and UD8U4WOC, remaining issue cards, dependencies, CI, release pipeline, verification, release. Prefixed attributes such as foo:id still count as id, accepted as pre-existing.
- 2026-12-10 Inkscape gating committed (c8fb740); 7I9XZWA9 back in todo. Running now: 60I023AM + BLQLP3CL (routing worker), 3V6OJ74R (CDP worker).

## Goal and the user words

- "ok, now very carefully enter plan mode, examine all the data we got, get an overview of the project codebase functionalities and flows, read the docs and the readme, read the commit messages, examine the comments, verify every assumption, and plan the necessary changes to get the project up to date and bug free, planning step by step, with detailed actionable steps and verifications steps in between. Meadure everything, including performances, test coverage, outdated libraries, etc. plan the fixes accurately, execute the plan, reminding the fact that there was a big issue under repair but it was interrupted in the middle, so there are clearly elements unfinished or broken in the code that you must detect and understand before fixing them. then when you fixed and updated everything, and the project is good for production again, including the publishing pipeline, create a new release and publish on github."
- "one important point: chrome is not installed on this machine. i use brave now."
- "there are circumstances where the direct connection is needed. just provide it ss an option in SVG-BBOX, making sure to autodetect the installed chrome-based browsers."
- "you have my authorization to do everything you need. i trust you. so solve all issues."
- "verify that you are planning a full automated detection and use of the available chrome-based browsers, plus the flexibility of using and controlling them directly or via puppeteer or google browser dev  kit."
- Choices: all Chromium family; security fixes plus safe minors; majors one per commit only if green.

## Reconciled decisions

- Backend selection uses one flag --backend (puppeteer default, puppeteer-attach, cdp, cdp-attach, undetectable, launcher, auto) and env SVG_BBOX_BACKEND; --cdp-url gives the attach address. The older names --cdp, --cdp-port and SVG_BBOX_DIRECT_CDP from the plan text are dropped.
- Browser precedence: --browser-path or SVG_BBOX_BROWSER_PATH, then PUPPETEER_EXECUTABLE_PATH, CHROME_PATH or CHROME_BIN, SVG_BBOX_BROWSER=<id>, then auto order.
- CI rehearsal: a baseline run on unchanged HEAD during the measurement phase, and a final run after the pipeline repair.
- release_conf tests.enabled stays false (CI is the gate); the stale comment is replaced.
- The npm publish needs one explicit user confirmation.

## Acceptance

- [ ] Every derived card is terminal
- [ ] Full test suite green locally and CI green on the release commit
- [ ] svg-bbox drives Brave with no environment variable set, on every backend that can run here
- [ ] The eight GitHub issues are fixed and covered by tests
- [ ] v1.4.0 published (GitHub release and npm) and post-publish checks pass

## Approval log

- 2026-12-10T10:03:37+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-18T19:48:44+0100 — column → backburner by main-agent@svg-bbox.
