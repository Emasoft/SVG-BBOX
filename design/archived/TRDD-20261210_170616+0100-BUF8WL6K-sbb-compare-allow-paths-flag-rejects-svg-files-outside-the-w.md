---
trdd-id: BUF8WL6K
title: sbb-compare allow-paths flag rejects SVG files outside the working directory
column: complete
status: archived
created: 2026-12-10T17:06:16+0100
updated: 2026-12-11T00:00:40+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T17:06:16+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# sbb-compare allow-paths flag rejects SVG files outside the working directory

Pre-existing, hidden while errors exited 1. sbb-compare.cjs about line 703 calls readSVGFileSafe(safePath), which calls validateFilePath without allowedDirs, so only the working directory is allowed. It fails closed (rejects files the user allowed), it does not let anything extra through. tests/integration/security-flags.test.js has two tests named KNOWN BUG that assert the failure; they must be turned back into success assertions.

## Acceptance

- [x] An SVG in an allowed directory outside the working directory compares successfully
- [x] A file outside every allowed directory is still rejected
- [x] The two KNOWN BUG tests assert success again

## Approval log

- 2026-12-10T17:06:16+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-11T00:00:40+0100 — COMPLETE by main-agent@svg-bbox. archived as complete (from column dev).

## Notes

Verified: present in release 1.3.1 (f6fbc7e). readSVGFileSafe (lib/security-utils.cjs:364) validates without allowedDirs. Same call shape in sbb-compare (several sites), sbb-extract, sbb-fix-viewbox, sbb-getbbox and sbb-test, so check each.
Fixed in 65a611d. security-flags and cli-arg-parser rerun by the main agent, exit 0. Only sbb-compare changed; the other four callers have no allow-paths flag.
