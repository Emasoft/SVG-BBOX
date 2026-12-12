---
trdd-id: 6HB0TI93
title: Repair the legacy test architecture card
column: todo
status: tasked
created: 2026-12-10T10:28:31+0100
updated: 2026-12-12T03:19:44+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: docs
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:28:31+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Repair the legacy test architecture card

trddgrep validate fails on the old card 882DEA1B (no column, no title). Run trddgrep fix --dry-run and apply only if mechanical.

## Acceptance

- [x] trddgrep validate reports no error for that card

## Approval log

- 2026-12-10T10:28:31+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Notes

- 2026-12-12 trddgrep fix 882DEA1B added a full frontmatter (column backburner, per the tool's uncertainty rule); lint findings for that card went 8 to 2 (warnings only); trddgrep validate --min-severity error now prints no error for any card. The legacy card's own content was not reviewed.
