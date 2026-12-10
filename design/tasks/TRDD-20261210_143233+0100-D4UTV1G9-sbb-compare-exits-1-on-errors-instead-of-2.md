---
trdd-id: D4UTV1G9
title: sbb-compare exits 1 on errors instead of 2
column: dev
status: tasked
created: 2026-12-10T14:32:33+0100
updated: 2026-12-10T14:38:27+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: bugfix
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T14:32:33+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# sbb-compare exits 1 on errors instead of 2

Start after the backend card UD8U4WOC hands back, because both edit sbb-compare.cjs.

Defect (read in code 2026-12-10). The catch in main() of sbb-compare.cjs sets process.exitCode to EXIT_CODES.COMPARISON_ERROR (2), then throws SVGBBoxError with code COMPARISON_FAILED. runCLI() calls getExitCode() in lib/cli-utils.cjs, which has no mapping for that code, returns 1 and calls process.exit(1). So a failed comparison and differing images both exit 1. lib/security-utils.cjs documents 0 identical, 1 differ, 2 error. Commit 2cca3f2 documented the wrong behaviour in the help text.

Fix: give the thrown error exitCode 2. Update the help EXIT CODES block, tests/unit/sbb-compare-help.test.js, and any README or test that expects 1 on error. Check argument errors that exit before main() reaches its try. Behaviour change, goes in the changelog.

## Acceptance

- [ ] Missing input file, invalid batch file and bad argument each exit 2, asserted by a test that fails before the fix
- [ ] Identical images exit 0 and differing images exit 1
- [ ] Help text lists 0, 1 and 2, asserted by a test
- [ ] The older test files for sbb-compare pass

## Approval log

- 2026-12-10T14:32:33+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.
- 2026-12-10T14:38:27+0100 — column → dev by main-agent@svg-bbox.

## Notes

2026-12-10 traced. Argument errors are a second path: parseArgs runs at the top of main() before the try and throws a plain Error, which getExitCode maps to 1. The fix must wrap main() so both paths exit 2. tests/integration/sbb-compare.test.js runCommandWithExitCode already treats 2 as the error code. No exit code table in README.md or API.md. Assigned to the UD8U4WOC worker as its first step, because both edit sbb-compare.cjs; this replaces the instruction above to wait for UD8U4WOC.
