---
trdd-id: GQ4XHLNF
title: Update dependencies with known vulnerabilities
column: todo
status: tasked
created: 2026-12-10T10:28:15+0100
updated: 2026-12-10T10:34:10+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: security
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:28:15+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Update dependencies with known vulnerabilities

After the bug fixes. Pass --minimum-release-age=0 on every bun add (a configured release age would silently pick older versions). sharp to 0.35 (breaking: install script, failOnError, jp2k, limitInputChannels default) and happy-dom 21 (CSS and iframe loading off by default), then re-run bun audit.

## Acceptance

- [ ] bun audit high and critical counts recorded before and after
- [ ] Tests touching sharp and happy-dom pass

## Approval log

- 2026-12-10T10:28:15+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
