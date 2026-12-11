---
trdd-id: VADHXESI
title: Publish release 1.4.0
column: todo
status: tasked
created: 2026-12-10T10:28:36+0100
updated: 2026-12-11T04:39:16+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: infra
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:28:36+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Publish release 1.4.0

After verification. Show version, changes and results; ask the user once before publishing; then ./scripts/release.sh minor --yes. Afterwards comment on and close issues 5 to 12 with the self-identification line, and verify npm and the GitHub release.

## Acceptance

- [ ] The user confirmed the publish
- [ ] npm view svg-bbox version prints 1.4.0 and the GitHub release exists
- [ ] The published GitHub release notes name the accepted puppeteer 26 limits and every behaviour change listed under Open items

## Approval log

- 2026-12-10T10:28:36+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Notes

The publish confirmation summary must name this behaviour change: sbb-compare now exits 2 on errors (was 1), commit 7603be5. The user has not answered the proposal for it.

## Open items

Changelog must also name: sbb-getbbox --filter rejects a regex starting with a dash.
Release notes, pending user acceptance - puppeteer 26 limits: a Chrome path set in a Puppeteer config file is not detected; browser download behind a proxy needs proxy-agent; unpacking on Linux needs unzip or yauzl. Also seen: attach test took 129-170 s vs 52-102 s, cause unknown. Alternative of staying on puppeteer 24 leaves 4 high advisories.
Changelog must also name: sbb-svg2png rejects --scale outside 1-32.
Changelog: --scale now rejects fractions below 1, values above 32 and non-numbers (all reached the renderer before). sbb-chrome-getbbox and sbb-chrome-extract now refuse inputs outside the working directory unless --allow-paths or --trusted-mode (TRDD-I150R53Z).
Changelog: getBBoxWithChrome and extractWithGetBBox as library calls also accept only a .svg inside the working directory unless allowedDirs is passed; sbb-chrome-getbbox exits 1 when any bbox fails; --backend cdp no longer waits about 5 s at exit.
Changelog: sbb-chrome-extract --batch exits 1 when any entry fails.
Changelog: sbb-compare waits for fonts instead of a fixed 8 s (SVG_BBOX_FONT_TIMEOUT_MS); SVGs with animation or images still wait 8 s.
