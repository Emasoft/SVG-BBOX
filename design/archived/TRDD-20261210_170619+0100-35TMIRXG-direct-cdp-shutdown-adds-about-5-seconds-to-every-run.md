---
trdd-id: 35TMIRXG
title: Direct CDP shutdown adds about 5 seconds to every run
column: complete
status: archived
created: 2026-12-10T17:06:19+0100
updated: 2026-12-11T03:00:44+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T17:06:19+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Direct CDP shutdown adds about 5 seconds to every run

--backend cdp took about 5 s longer than puppeteer (getbbox 10 s against 5 s, svg2png 8 s against 3 s). Inferred cause, to confirm: the delay(CLOSE_GRACE_MS) timer in launchDirect shutdown in lib/cdp-direct.cjs is never cleared, so node waits for it.

## Acceptance

- [x] A test shows the process exits within 1 s of the browser closing
- [x] No browser process or temp profile is left

## Approval log

- 2026-12-10T17:06:19+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-11T03:00:44+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Notes

Done. Main agent reran sbb-chrome-path-rule and cdp-direct (44 passed), typecheck, lint. Evidence: reports_dev/svg-bbox-plan/chrome-cdp-report.md.
