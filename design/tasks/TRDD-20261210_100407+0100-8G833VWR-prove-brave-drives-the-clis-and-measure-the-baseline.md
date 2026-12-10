---
trdd-id: 8G833VWR
title: Prove Brave drives the CLIs and measure the baseline
column: todo
status: tasked
created: 2026-12-10T10:04:07+0100
updated: 2026-12-10T10:04:30+0100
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

- [ ] sbb-getbbox, sbb-svg2png and sbb-compare succeed with SVG_BBOX_BROWSER_PATH set to Brave, and the browser source is reported as the environment variable
- [ ] ~/.cache/puppeteer still holds no downloaded browser
- [ ] Raw CDP launch of Brave answers /json/version and leaves no process or temp profile
- [ ] CI result on unchanged HEAD is recorded
- [ ] Baseline numbers are saved under reports_dev/svg-bbox-plan/baseline/

## Approval log

- 2026-12-10T10:04:07+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
