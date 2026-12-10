---
trdd-id: 8G833VWR
title: Prove Brave drives the CLIs and measure the baseline
column: complete
status: archived
created: 2026-12-10T10:04:07+0100
updated: 2026-12-10T10:45:29+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: spike
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:04:07+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: npt
---

# Prove Brave drives the CLIs and measure the baseline

## Task

Brave is the only Chromium-family browser on the development machine. Prove Puppeteer 24.35 drives it (sbb-getbbox, sbb-svg2png, sbb-compare), prove a raw CDP launch (DevToolsActivePort, /json/version), run a CI baseline on unchanged HEAD, and record lint, typecheck, format, one full coverage run, CLI timings, bun audit and bun outdated. If Puppeteer 24.35 cannot drive Brave, the Puppeteer bump comes before autodetection.

## Acceptance

- [x] sbb-getbbox, sbb-svg2png and sbb-compare succeed with SVG_BBOX_BROWSER_PATH set to Brave, and the browser source is reported as the environment variable
- [x] ~/.cache/puppeteer still holds no downloaded browser
- [x] Raw CDP launch of Brave answers /json/version and leaves no process or temp profile
- [x] CI result on unchanged HEAD is recorded
- [x] Baseline numbers are saved under reports_dev/svg-bbox-plan/baseline/

## Approval log

- 2026-12-10T10:04:07+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T10:06:18+0100 — column → dev by main-agent@svg-bbox.
- 2026-12-10T10:45:29+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Findings

- 2026-12-10 Puppeteer 24.35 drives Brave (Chrome/158.0.8127.108) with SVG_BBOX_BROWSER_PATH; findBrowser reports source user-specified. sbb-getbbox gives the exact 80x80 box. So the Puppeteer bump is NOT a prerequisite for autodetection.
- 2026-12-10 First sbb-svg2png run took 151.6 s wall with 1.8 s user CPU; the rerun took 4.7 s. Host load average was 60 to 90. A bare Puppeteer launch/screenshot/close cycle took about 3 s. Cause of the one slow run not identified.
- 2026-12-10 sbb-compare writes its HTML report into the current directory even when --out-diff points elsewhere.
- 2026-12-10 Raw CDP on Brave: DevToolsActivePort (port, /devtools/browser/<uuid>) after 1.5 s; /json/version answers; Node 26 WebSocket connects without --remote-allow-origins; createBrowserContext, createTarget, attachToTarget flatten, Runtime.evaluate getBBox and Page.captureScreenshot work.
- 2026-12-10 CI on HEAD f6fbc7e was green on 2026-04-30 (the red run was on 78cd6c2). Fresh baseline dispatched, run 48512733308.
- 2026-12-10 Medians of 3 runs at load 45 to 58: sbb-getbbox 5.1 s, sbb-svg2png 4.9 s, sbb-compare 20.3 s (exit 1 means the images differ, as the code intends; the help text wrongly says 0 for success).
- 2026-12-10 Full baseline on unchanged code with Brave via env var, load about 100: 662 tests, 602 passed, 6 failed, 54 skipped, plus fbf-cross-runtime suite failed to start (it launches Puppeteer's own Chrome). 1444 s. No coverage table was printed because tests failed. Failures: 2 ensure-browser tests (expect a Chrome), 4 Inkscape tests (3 killed by timeout, text2path retry then hits its own leftover output).
- 2026-12-10 typecheck passes; eslint clean on project files; prettier fails only on design/ cards; bun audit 24 packages, 89 entries (3 critical, 52 high, 33 moderate, 1 low). CI today on unchanged HEAD fails: ubuntu-latest is now 26.04 and Playwright 1.57.0 refuses to install there.
