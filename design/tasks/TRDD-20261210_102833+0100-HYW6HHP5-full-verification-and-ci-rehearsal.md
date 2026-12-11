---
trdd-id: HYW6HHP5
title: Full verification and CI rehearsal
column: todo
status: tasked
created: 2026-12-10T10:28:33+0100
updated: 2026-12-11T16:26:07+0100
current-owner: main-agent@svg-bbox
created-by: main-agent@svg-bbox
task-type: audit
min-approval-requirement: none
assignee: main-agent@svg-bbox
mandate: true
mandated-by: none
approved: true
approval-judge: main-agent@svg-bbox
approval-datetime: 2026-12-10T10:28:33+0100
parent-trdd: AU1P7GM7
derived: true
derived-kind: eht
---

# Full verification and CI rehearsal

After every other card. Full vitest with coverage compared with the baseline, e2e, backend matrix on Brave, leak check, bun audit, npm pack and install of the tarball in a temp dir, one run on Node 24, CI green on a rehearsal branch that is deleted afterwards.

## Acceptance

- [ ] Full suite and CI green
- [ ] Readiness report saved under reports/svg-bbox/
- [x] Installed .git/hooks/pre-push audit step replaced with the bun audit step from scripts/hooks/pre-push
- [ ] release.sh restores package.json and bun.lock when it fails after the version bump, shown by a run in a throwaway clone
- [ ] release.sh bump, commit, tag and rollback paths exercised in a throwaway clone with no push to the real remote
- [x] bun run build and validate-build pass, and getPuppeteerBrowserPath has a regression test
- [x] bun add with --minimum-release-age=0 verified to work (the bun binary has an error text requiring a positive number)
- [ ] svg-bbox browsers prints the backend that would be used (in the plan, not built), and every CLI flag is checked against the docs (only browser flags and variables were checked under TEGZPYA1)
- [x] vitest.config.js globalTeardown (not a vitest option, so tests/helpers/global-teardown.js never runs) is removed or replaced without its machine-wide pkill of headless Chrome
- [ ] A test run leaves no *_diff.png in the repo root (14 ignored ones are there now, suspected from sbb-compare tests without --out-diff)
- [ ] Every item under release.sh faults is fixed, or recorded as accepted with the reason; faults 1, 3, 4, 5 and 7 fixed before publishing; item 12 rechecked against the tag order CLAUDE.md describes
- [ ] The two viewbox-regeneration-accuracy failures (original versus regenerated viewBox renders differ; text_to_path goes from 1037 to 2332 wide) are explained as a product bug and fixed or accepted, or as a wrong test expectation
- [ ] The viewbox accuracy test assertions are corrected (they require exit status 0 for images that are meant to differ)

## Approval log

- 2026-12-10T10:28:33+0100 — MANDATE issued by main-agent@svg-bbox (min-approval-requirement: none). Pre-approved: issuer authority >= required approver. No approval request was sent.

## Notes

Add an invalid (pipe-separated) batch file case to tests/integration/sbb-compare-exit-codes.test.js. Run by hand 2026-12-10, it exits 2; the test only asserts a missing batch file.
Done in c8f1f61: the invalid batch file case is now in the exit code test (8 of 8 passed).
Caveat: that case was written after the D4UTV1G9 fix, so it never failed against the old code (a worker measured exit 1 there before). Also: the missing input, unknown flag, bad --fbf-frame and missing batch rows assert only exit 2; give each an expected message.
Flag-versus-docs check done in c081c95 (README, API.md, help strings); backend line done in c2b457b. Report reports_dev/svg-bbox-plan/upgrade-docs-report.md. Left unchanged as behaviour, not release blockers: sbb-compare --fbf-frame silently takes the first number of a list or range; sbb-extract -v means version only as first argument; --inkscape-path exists only on sbb-inkscape-getbbox; Inkscape help prints browser env vars; --scale ranges differ per tool; sbb-svg2png and sbb-chrome-getbbox read unknown short flags as positionals. Not checked: file-not-found exit rows of sbb-inkscape-extract and sbb-inkscape-svg2png.
Box 8 unticked again: README lines 1760-2160 were never accounted for in the flag check, now being verified. Two silent failures, wrongly filed above as not release blockers, are to be fixed: sbb-compare --fbf-frame takes the first number of a list or range without error; sbb-compare --batch exits 0 when pairs fail.
Review of the sbb-compare proposal passed; handed to the investigation worker: strict --fbf-frame in every affected tool (truncation known from code reading, extent being confirmed) and --batch exit 2 when any pair fails (breaking change, README, upgrade notes and tests included), plus README notes on the new edge rounding and what --force now keeps. text_to_path accuracy assertion changed to a viewBox coverage check, because sbb-compare aborts that pair without comparing pixels. Short-flag case read in code: sbb-svg2png with -q as second argument fails the output extension check, so no stray file is written; a third argument is silently ignored. Left as is.
Correction to the entry above: the text_to_path assertion change is only requested from the viewbox worker, not yet in the test file; no tracked source file had changed when checked. README sentences about the new rounding are committed only after the code change has passed its tests and is committed, and dropped otherwise. The two workers may run tests at the same time, so rerun any failing file alone before calling it a regression.
Open before committing the viewbox fix: (1) existing tests in sbb-getbbox.test.js and sbb-fix-viewbox.test.js were rewritten to accept boxes half a unit larger on whole-number drawings; unjustified until raw measurements or a render show something past the old edges. (2) No test shows the new rule stops flipping: case (iii) passed before the fix, only (iv) exercises keep-edge. (3) sbb-compare gave 0.20 and 0.00 percent for duplicate files, cause unknown, possibly the new font wait; once workers stop, repeat on current and 1.3.1. (4) The accuracy test leaves comparison HTML in the repo root (needs --no-html). (5) Confirm which worker modified lib/cli-utils.cjs, sbb-extract.cjs and the compare tests before staging.
Viewbox fix committed in 01f3d59 (report reports_dev/svg-bbox-plan/viewbox-fix-report.md: new test 4 of 4, fix-viewbox 24, units 8, getbbox 24, typecheck passes). Follow-up in progress: old tests go back to >= (strict checks depend on one machine's antialiasing), a repeat-run test on the alignment_table asset, --no-html in the accuracy compare. Still open: accuracy case original versus duplicate fails, cause unknown, compare on a quiet tree and against 1.3.1; README rounding notes (add that a kept edge must be on the 0.5 grid) wait for the sbb-compare worker; after it ends, confirm a valid --fbf-frame still compares, and fix sbb-getbbox, which still reads 7,23 as frame 7.
sbb-compare fixes committed in 0d2d095 (breaking: --batch exit 2 on a failed pair; report reports_dev/svg-bbox-plan/compare-fixes-investigation.md, its listed test files, lint and typecheck pass by that report). Being fixed now: a valid sbb-compare frame pin exits 2 in the default text output (present before this session), and sbb-getbbox --fbf-frame takes 7,23 as 7 and 0 as no pin. Left open: sbb-fix-viewbox --batch exits 0 when files fail (now documented in README).
From reviews: (1) correction, the frame-pin failure is known present at 9d4168f only; whether v1.3.1 has it is not checked. (2) Also open: sbb-getbbox silently ignores --fbf-frame and --sprite with --dir and --list. (3) Planned: sbb-fix-viewbox --batch exits non-zero when a file fails, with the README sentence updated. (4) After both workers end: run sbb-getbbox and viewbox-rounding-coverage tests on the settled tree; check the README claims that --quiet works around the pin bug and that getbbox --json without a value auto-names a file.
caafcfb was committed on the worker report, while sbb-getbbox.cjs was still being edited by another worker: rerun sbb-getbbox and viewbox-rounding-coverage tests after it ends. The three older tests with >= no longer detect the old clipping. --no-html does not stop sbb-compare writing the comparison HTML into the working directory, so do not tick the no-leftover-files box on that assumption.
Open, older than this session's commits: the sbb-compare HTML report inserts file names unescaped; the path check rejects < and > but not a double quote. Plan: escape them before release, once no worker is editing sbb-compare.cjs. Asked the user 2026-12-11: version 2.0.0 or 1.4.0, and how to apply the blocked release.sh restore fix (the guard also refused because untracked files exist; the user may apply it or allow it, no rewording around the guard).
Identical-files difference explained (reports_dev/svg-bbox-plan/dupdiff-report.md; Brave 158 on macOS): a REGRESSION of this release. Replacing sbb-compare's fixed 8 s sleep with the font wait (TRDD-HOVRENBA) captures while the render can still land in one of two anti-aliasing states: 5,888 px or 0. One-variable test with only the sleep restored: 10 of 10 clean; v1.3.1 10 of 10 clean; 300 ms and 2 s waits still flip. A --disable-gpu-rasterization flag also removed it but changes every tool's pixels, mechanism unknown, no tests run. Also: the frame-pin text-mode failure already exists in v1.3.1.
Proposal passed review; delegated: restore the padded settle wait in sbb-compare (fonts wait, then pad to SVG_BBOX_FONT_TIMEOUT_MS, default 8 s; animating SVGs unchanged). It is an observed workaround, mechanism unknown, so it must show 10 of 10 clean on the diagram AND on simple-circle.svg, plus all 9 accuracy cases with ENABLE_VIEWBOX_ACCURACY_TEST=1. After the silent-failures worker is committed: README upgrade notes (drop the faster claim). Then, as a separate commit: escape file names and SVG attribute values in the HTML report. Unmeasured: sbb-svg2png and other tools that screenshot may flicker the same way. A narrower alternative not taken: --disable-gpu-rasterization in sbb-compare's own launch args (10 of 10 clean, speed kept, but renders may then differ from PNGs made with GPU drawing).
Review: the README note must also warn that a shorter SVG_BBOX_FONT_TIMEOUT_MS can make results flicker and say which SVG kinds it affects. simple-circle.svg counts as proof only if the unchanged snapshot shows a difference through sbb-compare. Rerun the accuracy file after both workers' changes are committed.

## Open items

Installed .git/hooks/pre-push still runs npm audit; replace only that step with scripts/hooks/pre-push lines 145-209, keep --retry 2. release.sh bump, commit, tag, push and rollback paths were never run; cb51aa8 was only syntax-checked; a failing exit after the version bump restores nothing; get_config sed fallback unverified without yq. getPuppeteerBrowserPath has no regression test. bun run build and validate-build not run.
Order: land every code change first (dependency cards, scanner review, the code boxes here), then ONE full run with --coverage that also serves FIM7BBBG, with no worker alongside; rerun any failing file singly before calling it a regression. release.sh exercise: throwaway clone, origin set to a local bare repo, stub gh first on PATH; check the script and config for a hard-coded repo slug first. Rehearsal push: read ci.yml triggers (a branch push may run nothing without a draft PR), fix the hook audit step first, push in the background, and if Test exits 1 with all tests passing search the log for Unhandled.
- PIPELINE.md still names npm audit as the security step. Change it together with the pre-push hook audit step.
- Correction to the closed card DIRSYN6U (archived, immutable): its search for the removed build scripts used a word boundary in the regex and returned nothing, so it proved nothing. Redone without it on 2026-12-11 for javascript, typescript, markdown, json and yaml: the names remain only in the build.js header (which says they were removed), in cards, and in gitignored docs_dev and reports_dev files. Shell files still to be searched.
- Shell side of that search is done: scripts/release.sh, both tracked hooks and the installed pre-push hook have no hit.
- 2026-12-11 release exercise (reports_dev/svg-bbox-plan/release-exercise-report.md): the restore fix is NOT applied. git_safety_guard blocked the worker's edit of scripts/release.sh; it was not reworded or retried and no one else may redo it without the user's decision. Runs (b) and (c) used the unfixed script with tests disabled by config; the tag push was not exercised. 14 release.sh problems are listed in the report, among them npm not-published checks that pass when the registry is unreachable, and a summary line claiming tests passed when they were skipped. Global core.hooksPath means .git/hooks/pre-push never runs on this machine, so the full suite before a push must be run by hand.
- --minimum-release-age=0 proven 2026-12-11 with a bunfig gate of 63072000 s in /tmp: bun add svg-bbox@1.3.1 failed without the flag (published within minimum release age) and installed with it.
- Left by f9a94c4: no test reaches the sbb-compare to sbb-fix-viewbox child that now receives the typed CDP flags. lib/chrome-pool.cjs createBrowser still connects to SBB_BROWSER_WS without a host check; no module loads it, so delete it or guard it.
- Exception to the closed card XS99E2B9: its box says lint passed after each bump, but commit d5ebf54 (prettier) fails lint on PIPELINE.md by itself; lint passes from the next commit 1362411.
- vitest 5: the clean frozen-lockfile install was not proven locally (the package guard blocked the worker's command, not rerun; node_modules keeps a pnpm tree and packages the lock dropped). The rehearsal CI run is that proof; if it fails there, revert the vitest commit.
- release.sh faults 5, 6 and 7 fixed in c04b05a (fault 5 checked on the first of the two npm checks with a free version, a published one and a dead registry; the second is syntax-checked only). Faults 1, 3 and 4 wait for the user: the guard that blocked them is git_safety_guard.py handle_checkout_discard, whose regex matched the existing restore line quoted inside the edit command, then refused because the repo has untracked files.
- Correction: fault 6 was NOT fixed by c04b05a, five log_debug calls remained. Fixed in 66e2ccc; a search of release.sh for log_debug now finds nothing. Also since then: the second npm check (in main) was run alone with stubs for a free version, a published one and a dead registry, and the summary lines with tests on and off. Still never run inside a real release.
- Before publishing, in the throwaway clone: run both npm checks against a dead registry inside a real release run (so far only as cut-out blocks, the first with a stubbed portable_timeout), and run update_changelog with a git-cliff stub that exits 1 (fault 15; the three warnings on that path were never executed).
- Small fixes landed (report reports_dev/svg-bbox-plan/small-fixes-report.md). Build passes, minified file unchanged. Box 8: the backend line is done, the flag-versus-docs check is not. Box 10: confirm in the full run that no new *_diff.png appears; sbb-compare also still writes comparison HTML into the working directory by default. With ENABLE_VIEWBOX_ACCURACY_TEST=1 two viewbox tests fail (sbb-compare exits 1, images differ), believed older than this change, not proven.
- The two viewbox-regeneration-accuracy failures are older than this work: a run on a clone of tag v1.3.1 on 2026-12-11 fails the same two tests with the same assertion (sbb-compare status 1 instead of 0), 7 others pass. That run used today's node_modules. The tests are skipped unless ENABLE_VIEWBOX_ACCURACY_TEST is set; whether the difference they report is a product bug or a wrong expectation is not known.
- Narrowing the entry above: the 1.3.1 run used today's dependencies, so it only shows the old source also exits 1 with them. It does not yet rule out a dependency upgrade, and the two runs were compared by exit status only.
- Viewbox failures explained 2026-12-11. They also happen on 1.3.1 with its own locked dependencies (puppeteer 24.35.0, sharp 0.34.5, vitest 4.0.17). Run by hand on current code, sbb-compare aborts both pairs on aspect-ratio mismatch and reports 100 percent. text_to_path: the original has content outside its own viewBox (sbb-getbbox --ignore-vbox gives x -804.5, width 2332.5), so fix-viewbox --force widens the frame to fit it. alignment_table: the rebuilt viewBox rounds height 333.75 to 334, a ratio difference of 0.00124 over the 0.001 limit. Both are wrong test expectations, not a regression. The tests are left unchanged and still skipped by default.
- Viewbox failures confirmed independently 2026-12-11 with a browser-only render, no SvgVisualBBox (/tmp/svgbbox-verify/inkcheck.cjs). assets/test_text_to_path_advanced.svg: 42475 inked pixels at x -804 to -4, left of its own viewBox, 0 in a far-away control region, so the content that makes fix-viewbox --force widen the frame is real. assets/alignment_table_svg_preserveAspectRatio_attribute_diagram.svg: with the same viewBox the original and rebuilt files differ in 0.00 percent of pixels; each with its own viewBox 5.75 percent, under the test's 15 percent. Accepted for this release: the test assertions are wrong (they require exit 0, which sbb-compare never gives for differing images) and the tests stay skipped by default; correcting them is not done.
- CORRECTION to the two viewbox entries above: the limit for alignment_table is 5 percent (test line 195), not 15, so the 5.75 percent measured (own render, channel difference over 8 of 255) fails it. text_to_path is explained: the test expects over 50 percent difference and only its exit-status assertion is wrong. alignment_table is OPEN, waiting for the user: the test comment expects a rebuilt origin of -0.004,-0.001, fix-viewbox now writes -0.5,-0.5 and height 334 for an original of -0.084,-0.146 and 333.75, also on 1.3.1; sbb-compare then aborts on aspect ratio (0.00124 over 0.001). Question: accept this half-unit looseness for the release, or investigate the bbox precision first. The render script is now reports_dev/svg-bbox-plan/viewbox-inkcheck.cjs.
- BUG found 2026-12-11, replacing the words half-unit looseness above: fix-viewbox --force CLIPS the alignment_table drawing. Browser-only render at 10 px per unit (reports_dev/svg-bbox-plan/viewbox-extent.cjs): the drawing spans x 0 to 553.2 and y 0 to 333.6, the rebuilt viewBox ends at 553.0 and 333.5, so 0.2 units are cut on the right and 0.1 at the bottom, while 0.5 of empty margin is added left and top. The 1.3.1 release writes the same viewBox. Root cause not yet found.
- The 0.2 and 0.1 unit clipping figures are upper bounds (the render has 0.1 unit pixels and takes the outer edge of the last painted one). If the cause turns out not small and safe to fix, the user decides whether to release with it.

## release.sh faults

From the 2026-12-11 exercise, none fixed. Items marked inferred were not run.
1. run_quality_checks exits on failure, so no rollback runs and the bumped package.json stays.
2. A failing bump_version aborts via set -e with no restore (inferred).
3. Rollback restores only package.json and bun.lock; CHANGELOG.md and SvgVisualBBox.min.js stay staged while it reports a clean state.
4. The EXIT trap handle_exit restores nothing.
5. The npm not-published checks (about lines 4755 and 7498) pass when the registry is unreachable.
6. update_changelog calls log_debug, which does not exist (lines 6148, 6150).
7. The quality summary says tests passed when they are disabled and skipped.
8. main and origin are hard-coded, ignoring config git.remote and main_branch.
9. cleanup_on_interrupt leaves a local release commit in place (inferred).
10. After a failure past the push, the local tag stays and the advice includes git push --force and deleting the remote tag, based on the gh exit code only.
11. retry_with_backoff retries a push rejected by a hook three times.
12. The local annotated tag is never pushed by git; gh creates the remote tag (inferred).
13. Fixed shared /tmp file names; three of them are not cleaned up.
14. The npm ping registry is hard-coded (line 3862).
15. Suspected, not run: update_changelog assigns the git-cliff output under set -e, so a git-cliff failure may abort the release before the branch that treats it as non-fatal.

## Viewbox clip diagnosis 2026-12-11

Root cause: sbb-fix-viewbox.cjs 619-624 and sbb-getbbox.cjs (same helpers, v1.3.1 has them too) floor x,y and ceil width,height to 0.5 independently, so the right and bottom edges can fall short by just under 0.5 units. Measured on one file (alignment_table asset): 0.17 right, 0.10 bottom. Report reports_dev/svg-bbox-plan/viewbox-clip-report.md. Variants A, B, C each fail one of no-clip, stable, exact rects. Testing variant D (edge rounding, under --force keep an old grid edge that still covers). Apply D only if it passes the scratch checks, an independent browser render (viewbox-extent.cjs) and the covering test files, and getbbox gets a tested fix too; otherwise keep the 1.3.1 rounding, document the bound of under 0.5 units, and put it in the publish question for the user to veto. The alignment_table accuracy assertion needs rewriting either way (every variant box misses the compare tool 0.001 aspect-ratio limit, by calculation).
Correction: the claim above that every variant box misses the 0.001 aspect-ratio limit is wrong. Variant A pass 2 (554x334) is within it. The current box and the measured first-pass boxes miss it; variant D is unmeasured. Both gated accuracy tests (alignment_table and text_to_path) have expectations that need correcting regardless of the rounding fix. getbbox candidate must also equal the viewBox of D output when run on it, or the difference gets documented. The under-0.5 bound is from rounding only, on top of the measurement's own error.
Variant D result (reports_dev/svg-bbox-plan/viewbox-hyst-report.md): passes 2 to 4 byte-identical on both assets, the three rect fixtures byte-identical to the current tool, right and bottom cover the measured edges on every pass. One gap against the browser render: on text_to_path pass 1 the left edge -804.5 (same value the current code writes) leaves a sliver under 0.5 units outside at render scales 1 and 2 only. DECISION: apply D to fix-viewbox and plain edge rounding to getbbox, since that sliver is not made by this change. To document: getbbox run on a fix-viewbox output can differ from its viewBox by 0.5 on some edges. Covering tests must pass before commit.
