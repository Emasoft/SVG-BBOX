---
trdd-id: ZO4NS1G0
title: Ignore credential files in git
column: complete
status: archived
created: 2026-12-10T10:04:04+0100
updated: 2026-12-10T10:06:14+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: infra
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:04:04+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: npt
implementation-commits: [b0e65b4]
---

# Ignore credential files in git

## Task

The janitor reports credential classes missing from .gitignore (id_rsa*, *.pem, *.key and more). Add them. Do not ignore .claude/ as a whole; ignore .claude/settings.local.json, its backup copies and .claude/local/ only. The secret-scanning pre-commit hook is already active through the global hooks path.

## Acceptance

- [x] git check-ignore -v matches id_rsa, x.pem, x.key, .env.local, .claude/local/x and a .claude/settings.local.json backup name
- [x] No tracked file became ignored (git ls-files -ci --exclude-standard prints nothing new)

## Approval log

- 2026-12-10T10:04:04+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T10:06:14+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column todo).
