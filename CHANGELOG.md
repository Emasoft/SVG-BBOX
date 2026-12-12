# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.4.0] - 2026-12-12

### ✗ Bug Fixes

- Href/id rewrite and setViewBoxOnObjects margins (#9, #7)
- Route every browser lookup through one finder; close browser when newPage fails (TRDD-60I023AM, TRDD-BLQLP3CL, #5)
- Jpg output path and non-pixel viewBox dimensions (#12, #10, TRDD-NVV8R1VE, TRDD-F8FJ8X9A)
- Jitter env value, compare batch help, ./umd export (#11, #8, #6, TRDD-3BG7RGKY, TRDD-BLQNWC1O, TRDD-Y6QIUEO0)
- Sbb-compare exits 2 on errors, 1 only when images differ (TRDD-D4UTV1G9)
- Exit after saving even when a browser helper outlives the browser (TRDD-NMBE4SZ7)
- Repair the release pipeline for bun (TRDD-VI6L3429)
- Let an interrupted release restore the version bump (TRDD-VI6L3429)
- Let release validation pass on macOS (TRDD-VI6L3429)
- Honour --allow-paths and --trusted-mode when sbb-compare reads SVGs (TRDD-BUF8WL6K)
- A value flag no longer swallows the next flag (TRDD-PWF4BUK9)
- Reject --scale values outside 1-32 (TRDD-K315E61S)
- Clear the close grace timer so --backend cdp exits at once (TRDD-35TMIRXG)
- Sbb-chrome tools apply the input path rule and report failures (TRDD-I150R53Z)
- Sbb-chrome-extract --batch exits 1 when an entry fails (TRDD-N2FJ8VX7)
- Only a typed flag allows a remote browser, and value flags stop eating flags (TRDD-UD8U4WOC, TRDD-KQNXEFDV) ⚠ **BREAKING**
- **release**: Stop on an unreachable registry and stop claiming skipped tests passed (TRDD-HYW6HHP5)
- **release**: Replace the five remaining calls to the missing log_debug (TRDD-HYW6HHP5)
- Show the backend in svg-bbox browsers, host-check the pool, drop the dead teardown (TRDD-HYW6HHP5)
- **cli**: Round viewBox and bbox edges outward so drawings are not clipped (TRDD-HYW6HHP5)
- **cli**: Reject bad --fbf-frame values and fail sbb-compare --batch on a failed pair (TRDD-HYW6HHP5) ⚠ **BREAKING**
- **cli**: Make frame pins work in sbb-compare text mode and reject bad ones in sbb-getbbox (TRDD-HYW6HHP5) ⚠ **BREAKING**
- **cli**: Stop failing silently in fix-viewbox --batch and getbbox --dir/--list (TRDD-HYW6HHP5) ⚠ **BREAKING**
- **compare**: Wait the full render time so identical files compare equal (TRDD-HYW6HHP5)
- **compare**: Escape file names and CLI values in the HTML report (TRDD-HYW6HHP5)
- **hooks**: Drop local from pre-push show_time, which runs under #!/bin/sh (TRDD-D8X7HGBW)
- **compare**: Capture until two consecutive renders match (TRDD-HYW6HHP5)
- **compare**: Satisfy the type checker for the capture buffer (TRDD-HYW6HHP5)
- **compare**: Recreate shared .tmp-compare dir if a concurrent process removed it

### ◆ Documentation

- Ship the third-party MIT notices (TRDD-TEGZPYA1)
- Make docs and help match the code, document backends (TRDD-K315E61S, TRDD-TEGZPYA1)
- PIPELINE.md names bun audit, the audit this repo can run (TRDD-HYW6HHP5)
- Add 1.3.x upgrade notes and correct CLI flag docs (TRDD-HYW6HHP5)
- Add the release readiness report

### ★ New Features

- Detect every installed Chromium-family browser
- Add direct CDP client and page adapter (TRDD-3V6OJ74R)
- Selectable browser backends (--backend) with attach, direct CDP and launcher modes (TRDD-UD8U4WOC)

### Miscellaneous Tasks

- **gitignore**: Ignore credential files (TRDD-ZO4NS1G0)
- Record the baseline and keep Prettier off tool-written cards
- **lint**: Ignore every *_dev scratch folder
- Update and pin actions, least privilege, ubuntu-24.04, check tag matches version (TRDD-TMEP3LQU)
- Update vulnerable dependencies (TRDD-GQ4XHLNF)
- Remove the unused happy-dom dev dependency (TRDD-GQ4XHLNF)
- Update the Python release tool dependencies (TRDD-SSDXE6UO)
- Keep task card commits out of the changelog (TRDD-VADHXESI)
- Track reports/ and keep reports_dev/ ignored

### ⚡ Performance Improvements

- Sbb-compare waits for fonts instead of sleeping 8 s (TRDD-HOVRENBA)

### ↻ Code Refactoring

- One timeout truth, drop the unused Bun build scripts (TRDD-DIRSYN6U)
- **compare**: Import pathToFileURL at the top of sbb-compare (TRDD-HYW6HHP5)

### ◇ Styling

- Reformat PIPELINE.md for prettier 3.10 (TRDD-XS99E2B9)
- Format the release readiness report

### ✓ Testing

- Run Inkscape tests only when Inkscape is already open
- Assert exit 2 for an invalid batch file and name the missing flag value (TRDD-D4UTV1G9)
- Require the batch format message, not only exit 2 (TRDD-D4UTV1G9)
- Kill leftover helpers of the browsers the test helpers launch (TRDD-NMBE4SZ7)
- Kill leftover helpers in the tests that launch their own browser (TRDD-NMBE4SZ7)
- Skip Inkscape tests honestly and stop writing tracked fixtures (TRDD-7I9XZWA9)
- Point a stale comment at the teardown that exists (TRDD-HYW6HHP5)
- Make viewbox rounding tests portable and prove repeat runs settle (TRDD-HYW6HHP5)
- **cdp**: Use a portable fake browser so the timeout test passes on Linux (TRDD-TMEP3LQU)

### Security

- Upgrade puppeteer to 26 to clear the last high advisories (TRDD-GQ4XHLNF)

## [1.3.1] - 2026-04-30

### ★ New Features

- **cli**: Unified rich help screens for every CLI tool + install/uninstall docs

### Miscellaneous Tasks

- **release**: V1.3.1

## [1.3.0] - 2026-04-30

### ✗ Bug Fixes

- **release**: Make update_changelog read version from package.json + clean test fixtures
- **inkscape**: Stagger parallel launches with startup jitter + bigger timeouts

### ◆ Documentation

- **readme**: Surface FBF.SVG frame support and link to svg2fbf companion repo

### ★ New Features

- Unified FBF.SVG support across every runtime + Node CJS shim

### Miscellaneous Tasks

- **release**: V1.3.0

## [1.2.1] - 2026-04-29

### ✗ Bug Fixes

- **release**: Make update_changelog fail-fast and self-heal from package.json
- **release**: Include rebuilt SvgVisualBBox.min.js in the release commit
- **ci**: Make flaky test runs debuggable + auto-retry under CI
- **ci**: Stop running flaky library suite on min.js-only changes
- Audit fixes for FBF + release pipeline (v1.2.1)
- **test**: Bump local vitest retry to 2 to match CI
- **test**: Reduce vitest maxConcurrency 10 → 5 to avoid timeout flakes
- **test**: Bump TEST/HOOK timeouts 60s→120s to fix vitest race
- **test**: Reduce vitest concurrency 5→3, bump diff-score test to 180s
- **puppeteer**: Set protocolTimeout=120s on all browser launches
- **test**: Bump 'missing web fonts' test timeout to 180s
- **test**: Bump all 60s inline timeouts to 120-180s
- **test**: Use CLI_EXEC_TIMEOUT (120s) instead of CLI_TIMEOUT_MS (30s)
- **test**: Drop vitest concurrency to 2, fix timeout-test budget
- **test**: Bump CLI_EXEC_TIMEOUT from *2 to *4 in 12 integration tests
- **test**: Drop vitest concurrency to 1 (sequential), bump protocol timeout to 300s
- **test**: Bump html-preview hook timeouts to 600s
- **puppeteer**: Close pages on safeShutdown to prevent tab leak
- **release**: Yq // operator treats false as null

### ★ New Features

- **test**: Shared Chromium architecture for vitest concurrency 15
- **test**: Phase 3 in-process CLI helper for ~10x test speedup

### Miscellaneous Tasks

- Gitignore .claude/chat_history and hook_debug.log
- **release**: Disable local tests for v1.2.1 release
- **release**: Bump version to 1.2.1

### ◇ Styling

- Auto-format multi-line require destructuring

### ✓ Testing

- **inkscape**: Detect installation by filesystem path, not by launching

## [1.2.0] - 2026-04-29

### ✗ Bug Fixes

- **release**: Detect non-TTY confirmation prompt instead of failing silently

### ◆ Documentation

- **sbb-svg2png**: Document --fbf-frame in script header and README reference
- **changelog**: Fix multiline inline-code that broke markdown audit

### ★ New Features

- **sbb-svg2png**: Add --fbf-frame for rendering FBF.SVG frames to PNG
- **sbb-compare**: Add --fbf-frame for FBF.SVG frame-aware comparison

### Miscellaneous Tasks

- Ignore Claude Code plugin caches in git and prettier
- **release**: Bump version to 1.2.0

## [1.1.11] - 2026-01-22

### ✗ Bug Fixes

- **cli**: Support optional --json flag with 3 modes

### Miscellaneous Tasks

- **release**: Bump version to 1.1.11

### Build

- Regenerate minified file with v1.1.10 preamble

## [1.1.10] - 2026-01-22

### ✗ Bug Fixes

- **audit**: Address 52 minor issues from codebase audit
- **ci**: Improve CI reliability and add comprehensive pipeline documentation
- **audit**: Address 52 minor issues from codebase audit
- **typecheck**: Resolve TypeScript errors in CLI scripts
- **release**: Use bun instead of pnpm for lockfile verification

### ★ New Features

- **release**: Add comprehensive documentation audit validator
- **cli**: Add ASCII art banner to all CLI tools
- **security**: Remove file size limits for large SVG support

### Miscellaneous Tasks

- Ignore local Claude settings
- Stop tracking local Claude settings
- **release**: Bump version to 1.1.10

### ✓ Testing

- **fixtures**: Add text-sample-paths.svg test fixture
- **security**: Update tests for removed file size limits
- **integration**: Update tests for removed file size limits

## [1.1.9] - 2026-01-18

### ✗ Bug Fixes

- **release**: Comprehensive audit and improvements to release pipeline
- **hooks**: Re-stage formatted files in pre-commit hook
- **audit**: Comprehensive codebase audit fixes
- **ci**: Install Chrome before running tests in publish workflow
- **test**: Update trusted-mode test to check success rather than warning message

### ◆ Documentation

- Document workflow version validation and bun verification safeguards
- Regenerate CHANGELOG.md with v1.1.3-v1.1.8 entries
- **CLAUDE.md**: Make unified publish pipeline mandatory
- Update README CLI options and regenerate CHANGELOG

### ★ New Features

- **release**: Add workflow version validation and bun verification
- **release**: Auto-update CHANGELOG.md during releases

### Miscellaneous Tasks

- **release**: Bump version to 1.1.9

### ◇ Styling

- Fix Prettier formatting in README.md changelog section

## [1.1.8] - 2026-01-17

### ✗ Bug Fixes

- Address CLI tool issues and update tests for exit code 1 handling
- NaN handling bug, --trusted-mode fix, tests and docs for security flags
- **ci**: Update bun version to 1.3.5 and regenerate lockfile
- **ci**: Use bunx for tests, fix Windows string escaping
- **ci**: Extract browser verification to separate scripts
- **tests**: Skip reference renderer tests in CI
- **release**: Add bun lockfile support
- **ci**: Update Bun version in publish workflow to 1.3.5

### ◆ Documentation

- Update puppeteer browser install command to use bunx
- **README**: Fix browser installation instructions

### ★ New Features

- **browser**: Add robust browser detection and multi-platform CI
- **sbb-compare**: Add path security flags, timeout config, quiet mode, and exit codes

### Miscellaneous Tasks

- Add browser detection verification to CI/CD workflows
- Switch from pnpm to bun for package management
- **release**: Bump version to 1.1.8

### Build

- Regenerate minified library for v1.1.7

## [1.1.7] - 2026-01-10

### ◆ Documentation

- Add comprehensive installation guide with bun trust instructions

### ★ New Features

- Lazy Chromium download for seamless bun/npm install
- Support Chrome and Chromium on all platforms

### Miscellaneous Tasks

- **release**: Bump version to 1.1.7

## [1.1.5] - 2026-01-10

### ✗ Bug Fixes

- **sbb-compare**: Use exact diff score calculation (differentPixels / totalPixels * 100)
- **tests**: Improve test reliability and add reference renderer documentation

### ◆ Documentation

- Add Bun as recommended package manager for installation

### Miscellaneous Tasks

- Prefer bun over pnpm for JS/TS development
- **release**: Bump version to 1.1.5

### ◇ Styling

- Apply Prettier formatting

### ✓ Testing

- Add Python reference renderer and comprehensive rasterization tests

### Build

- Sync minified library version to 1.1.4

## [1.1.4] - 2026-01-09

### ✗ Bug Fixes

- **release**: Add safeguards for flaky pre-commit hooks and test artifacts
- **release**: Improve cleanup_test_artifacts and commit_version_bump robustness

### ◆ Documentation

- Update release safeguards with actual commit references

### Miscellaneous Tasks

- Remove incorrectly tracked temp test file
- **release**: Bump version to 1.1.4

### Build

- Regenerate minified library for v1.1.3

## [1.1.3] - 2026-01-08

### ✗ Bug Fixes

- Comprehensive codebase audit fixes (Agent Swarm Pattern)
- **security**: Second audit swarm - fix CRITICAL + MAJOR issues
- **security**: Second audit swarm - fix CRITICAL + MAJOR issues
- **sbb-fix-viewbox**: Preserve percentage dimensions in force mode
- **cli**: Improve bbox calculation consistency and idempotency
- **inkscape**: Increase Inkscape detection timeout from 5s to 15s

### ★ New Features

- **svg2png**: Add --jpg and --delete-png-after options for JPEG conversion

### Miscellaneous Tasks

- **build**: Rebuild minified file and fix flaky security tests
- Ignore temp test artifacts in gitignore
- **release**: Bump version to 1.1.3

### ◇ Styling

- Format security tests

## [1.1.2] - 2026-01-01

### ✗ Bug Fixes

- **tests**: Resolve font and hook timeout issues in test suite
- Add null/undefined parameter validation to wrapError function
- **security**: Comprehensive security hardening and defensive programming
- **release**: Update UMD validation to accept minified patterns
- **release**: Skip tsconfig.json from JSON validation

### ◆ Documentation

- **cli**: Add help handler to cli-utils.cjs and CLI reference

### ★ New Features

- Add JSDoc type annotations for TypeScript checking
- **build**: Migrate to Bun bundler for faster builds

### Miscellaneous Tasks

- **release**: Bump version to 1.1.2

### Build

- Regenerate minified library with v1.1.2

## [1.1.1] - 2025-12-19

### ✗ Bug Fixes

- **release-tool**: Filter CI workflow monitoring by commit SHA

### ★ New Features

- **release-tool**: Add comprehensive CI monitoring safeguards

### Miscellaneous Tasks

- **release**: Bump version to 1.1.1

### Build

- Regenerate minified library with v1.1.0

## [1.1.0] - 2025-12-19

### ✗ Bug Fixes

- **release-tool**: Update Pydantic models to match actual config structure
- **release**: Comprehensive detection function improvements
- **release-tool**: Add publishers field to ReleaseConfig model

### ◆ Documentation

- Add Python release tool documentation to CLAUDE.md

### ★ New Features

- **release**: Add multi-ecosystem support for package managers
- **release**: Add Python release tool foundation (Phases 1-2)
- **release-tool**: Phase 3 - Implement comprehensive validators
- **release-tool**: Phase 4 - Implement publishers, CI monitoring, and rollback
- **release**: Add multi-ecosystem and multi-publisher support
- **release**: Add Go module proxy publisher
- **release**: Add auto-discovery of publishers on startup
- **release**: Add comprehensive test suite for Python release tool

### Miscellaneous Tasks

- Update minified bundle and release tooling
- Update changelog and dependencies for v1.1.0
- **release**: Add discovered publishers to release config
- **release**: Bump version to 1.1.0

### ◇ Styling

- Format publishers list in release config

## [1.0.29] - 2025-12-13

### ✗ Bug Fixes

- **release**: Use explicit commit SHA for gh release --target

### ◆ Documentation

- Add gh release --target HEAD troubleshooting

### ★ New Features

- **release**: Add configurable release_conf.yml support
- **release**: Auto-generate config if not found
- **release**: Add dependency detection, CI analysis, and --check flag

### Miscellaneous Tasks

- Auto-fix issues before release (lint, vitest config)

### ◇ Styling

- Normalize quotes in release_conf.yml (double to single)

## [1.0.28] - 2025-12-13

### ✗ Bug Fixes

- **release**: Add --target HEAD to gh release create

### Miscellaneous Tasks

- Auto-fix issues before release (lint, vitest config)

### ⚡ Performance Improvements

- **release**: Add selective testing and increase CI timeout

### Build

- Regenerate minified library for v1.0.27

## [1.0.27] - 2025-12-13

### ✗ Bug Fixes

- **release**: Fix jq parsing bug in CI workflow monitoring
- **release**: Address shellcheck warnings and improve consistency
- **release**: Improve output formatting and shellcheck compliance
- **release**: Fix critical bugs and add missing local declarations

### Miscellaneous Tasks

- Auto-fix issues before release (lint, vitest config)

## [1.0.26] - 2025-12-12

### ✗ Bug Fixes

- **release**: Add auto-rebuild safeguard for version mismatch
- **test**: Fix inkscape-extract batch tests path validation
- **test**: Increase timeouts for slow tests (Puppeteer, sbb-compare)

### ★ New Features

- **cli**: Add stdout support and expand allowed dirs for JSON output
- **release**: Add comprehensive CI/CD pre-flight checks
- **release**: Add comprehensive quality checks matching CI exactly

### Miscellaneous Tasks

- Auto-fix issues before release (lint, vitest config)
- Auto-fix issues before release (lint, vitest config)

### ↻ Code Refactoring

- **cli**: Centralize JSON output handling (DRY) and add EPIPE handler

### Build

- Regenerate minified library for v1.0.25

## [1.0.24] - 2025-12-12

### ✗ Bug Fixes

- Rebuild minified library with correct v1.0.23 version header

### Miscellaneous Tasks

- **release**: Bump version to 1.0.24

## [1.0.23] - 2025-12-12

### Miscellaneous Tasks

- Add .claude/ to .prettierignore
- **release**: Bump version to 1.0.22
- Auto-fix issues before release (lint, vitest config)

## [1.0.21] - 2025-12-10

### ✗ Bug Fixes

- **ci**: Address critical CI reliability issues
- Address critical issues from comprehensive audit
- **deps**: Override webidl-conversions to 7.0.0 for Node 18 compatibility
- **deps**: Override parse5 to 7.1.2 for Node 18 CommonJS compatibility
- **sbb-test**: Defer puppeteer/chrome-launcher loading for --help/--version
- **test-selective**: Add shell:true for Windows pnpm compatibility

### Miscellaneous Tasks

- **release**: Bump version to 1.0.21

### Build

- Regenerate minified library for v1.0.20

## [1.0.20] - 2025-12-10

### ✗ Bug Fixes

- **ci**: Enable selective testing for pushes to main/develop
- **inkscape-text2path**: Support explicit output paths in batch mode
- **inkscape-text2path**: Use separate args for --export-filename
- **ci**: Use pnpm exec instead of npx for Windows compatibility

### ★ New Features

- **inkscape-tools**: Add input/output pair support to all batch modes
- Add batch mode to remaining CLI tools

### Miscellaneous Tasks

- Rebuild minified file to sync version
- **release**: Bump version to 1.0.20

## [1.0.19] - 2025-12-04

### Miscellaneous Tasks

- Add missing multi-objects.svg test fixture
- **release**: Bump version to 1.0.19

## [1.0.18] - 2025-12-04

### ✗ Bug Fixes

- **ci**: Prevent CHANGELOG.md Prettier failures and suppress intentional test skip warnings

### Miscellaneous Tasks

- **release**: Bump version to 1.0.18

## [1.0.17] - 2025-12-03

### ✗ Bug Fixes

- **postinstall**: Fix ESLint errors in post-install script

### ★ New Features

- **dx**: Add postinstall welcome message with CLI reference

### Miscellaneous Tasks

- **release**: Bump version to 1.0.15
- **release**: Bump version to 1.0.16
- **release**: Bump version to 1.0.17

### ◇ Styling

- Format CHANGELOG.md with prettier

### Build

- Regenerate minified file to sync version with package.json (1.0.16)

## [1.0.14] - 2025-12-02

### ✗ Bug Fixes

- **ci**: Install pnpm before setup-node for caching
- **ci**: Use Node 22 for coverage (node:inspector/promises requires 19+)

### ◆ Documentation

- Rename obsolete sbb-extractor references to sbb-extract
- Update CHANGELOG with v1.0.11-v1.0.13 entries

### Miscellaneous Tasks

- **release**: Bump version to 1.0.14

### ↻ Code Refactoring

- **lib**: Add shared Puppeteer browser utilities
- **cli**: Rename sbb-comparer to sbb-compare for verb consistency

### ◇ Styling

- Format CHANGELOG.md with Prettier

## [1.0.13] - 2025-12-02

### ✗ Bug Fixes

- **security**: Comprehensive audit fixes for error handling and validation
- **tests**: Limit reverse dependency tracking to library files only
- **test**: Add margin to named color background test to expose background at corners
- **test**: Handle Windows npm pack empty stdout in package-installation test
- **test**: Add shell: true for Windows npm command compatibility ([#46](https://github.com/Emasoft/SVG-BBOX/issues/46))
- **test**: Add graceful termination to prevent hanging test processes
- **critical**: Fix viewBox modification and resolution bugs in svg2png/comparer
- **extract,comparer**: ViewBox preservation and threshold range

### ◆ Documentation

- Add output format contract documentation for tool dependencies

### ★ New Features

- **infra**: Infrastructure Overhaul Phase 1-2 - Publishing Pipeline Hardening + Test Expansion
- **cli**: Add createModeArgParser for multi-mode CLI tools (Phase 4 P1)
- **cli**: Add modeFlags support to createModeArgParser (Phase 4 P3)

### Miscellaneous Tasks

- **test**: Add test log infrastructure with timestamped JSON output
- Clean up formatting and remove redundant fixture
- **release**: Bump version to 1.0.13

### ↻ Code Refactoring

- **sbb-extract**: Use createModeArgParser with modeFlags (Phase 4 P6)
- **sbb-comparer**: Use createModeArgParser with modeFlags (Phase 4 P7)
- **ci**: Major CI pipeline rewrite for reliability (21→8 jobs)

### ✓ Testing

- **integration**: Add registry-based installation verification test (Phase 2.2)
- **critical**: Add regression tests for viewBox and resolution bugs

### Build

- Regenerate minified file to sync version with package.json (1.0.12)

## [1.0.12] - 2025-11-29

### ✗ Bug Fixes

- **tests**: Fix ESLint warnings and Vitest worker crash
- **release**: CRITICAL - redirect log output to stderr
- Add get_bboxes_for_text2path.cjs example script
- **tests**: Handle null stderr on Windows in package-installation test
- **sbb-comparer**: CRITICAL - Handle percentage width/height values correctly
- **sbb-fix-viewbox**: Add --overwrite flag, default to _fixed suffix for safety ⚠ **BREAKING**
- **sbb-comparer**: Add aspect ratio validation to prevent meaningless comparisons ⚠ **BREAKING**
- **examples**: Resolve 15+ critical issues in local-vs-global-coordinates.cjs
- **release**: Add comprehensive safeguards against ANSI code contamination in version strings
- **release**: CRITICAL - Fix npm hook output contamination by silencing npm and reading from package.json
- **publish**: Add package installation test + fix broken npm package ([#46](https://github.com/Emasoft/SVG-BBOX/issues/46))

### ◆ Documentation

- **tests**: Update viewbox-regeneration-accuracy test to reflect bug fix
- **examples**: Add local vs global coordinates demonstration script
- **API**: Add comprehensive Coordinate Systems section
- **CLAUDE**: Document release safeguards and version tag format requirements
- **CLAUDE**: Document npm lifecycle hook contamination fix and updated safeguards
- **CLAUDE**: Add 'Source of Truth Pattern' insight to release safeguards

### ★ New Features

- **release**: Make release.sh bulletproof with auto-fix and rollback
- **critical-bug**: Add --force option to sbb-fix-viewbox and expose critical viewBox regeneration bug

### Miscellaneous Tasks

- Auto-fix issues before release (lint, vitest config)

### ↻ Code Refactoring

- **sbb-comparer**: Remove redundant execFile import from regenerateViewBox

### ✓ Testing

- **sbb-getbbox**: Add comprehensive integration test coverage
- **sbb-fix-viewbox**: Add comprehensive integration test coverage
- **integration**: Add test coverage for sbb-extract and sbb-svg2png (SKIP HOOK)

## [1.0.11] - 2025-11-28

### ✗ Bug Fixes

- **tests**: Fix backwards logic - skip tests when no changes detected
- **tests**: Fix SECOND backwards logic - skip tests when 0 tests needed
- **tests**: CRITICAL - SvgVisualBBox.js should ONLY test tools that import it
- **publish**: Add config/ directory to npm package ([#46](https://github.com/Emasoft/SVG-BBOX/issues/46))
- **publish**: Add package installation test + fix broken npm package ([#46](https://github.com/Emasoft/SVG-BBOX/issues/46))

### ◆ Documentation

- Improve release workflow documentation - clarify CI wait steps and race condition prevention

### ★ New Features

- **release**: Add automated release script with proper GitHub Release → npm sequencing
- **release**: Improve release notes and fix test-selective for documentation files
- **tests**: Integrate Python filesystem-based change detection
- **tests**: Implement runtime dependency detection
- **release**: Improve release workflow with CI monitoring and professional release notes

### Miscellaneous Tasks

- **release**: Bump version to 1.0.11

### ↻ Code Refactoring

- **release**: Make release script fully generic

## [1.0.10] - 2025-11-28

### ✗ Bug Fixes

- **docs**: Fix typos and add viewBox to aspect ratio diagram
- **reliability**: Add file locking and timeouts (Issues #17, #4)
- **security**: Add git ref validation to prevent command injection ([#10](https://github.com/Emasoft/SVG-BBOX/issues/10))
- **publish**: Add build validation to prepublishOnly ([#40](https://github.com/Emasoft/SVG-BBOX/issues/40))

### ◆ Documentation

- **readme**: Fix TOC to match actual section structure
- **policy**: Add publishing policy to never push/publish without user approval
- **readme**: Add preserveAspectRatio diagram to sbb-comparer section
- **claude**: Add critical instruction to use js-code-fixer for JS/TS files

### ★ New Features

- **cli**: Add sbb-inkscape-getbbox and interactive tool selection

### ⚡ Performance Improvements

- **tests**: Phase 1 test performance optimizations
- **tests**: Phases 1 & 2 test performance optimizations
- **tests**: Optimize E2E test performance with shared page pattern (Issues #8, #18)

### ↻ Code Refactoring

- **cli**: Clarify tool naming with algorithm prefixes ⚠ **BREAKING**
- **tests**: Additional code quality improvements for test-selective.cjs
- **tests**: Round 3 - Architectural improvements and code quality fixes
- **ci**: Centralize all configuration constants (Issues #17-20)
- **config**: Create centralized timeout configuration (Issue #45 Phase 1)
- **config**: Complete centralized timeout migration (Issue #45 Phase 2)

## [1.0.9] - 2025-11-27

### ✗ Bug Fixes

- **ci**: Strip publish.yml to minimal OIDC-only workflow
- **ci**: Add npm install for prepublishOnly script dependencies

### Miscellaneous Tasks

- **ci**: Add comprehensive npm OIDC diagnostics per GitHub Copilot
- **release**: Prepare for v1.0.8 release

## [1.0.8] - 2025-11-27

### ✗ Bug Fixes

- **docs**: Force white background on comparison table for dark mode
- **docs**: Use theme-aware images for dark mode compatibility
- Multiple CI/CD and test infrastructure improvements
- **docs**: Increase logo sizes in comparison table for better visibility
- **docs**: Use width instead of height for logo consistency
- Update vitest config for v4 compatibility
- **ci**: Properly configure OIDC trusted publishing for npm
- **ci**: Use Node.js 24 with npm 11.6.0 for OIDC trusted publishing
- **ci**: Add required registry-url to setup-node for OIDC
- **ci**: Apply GitHub Copilot recommendations for OIDC publishing

### ◆ Documentation

- Add comprehensive npm trusted publishing discovery documentation

### Miscellaneous Tasks

- **ci**: Remove explicit --provenance flag from npm publish
- Update vitest to 4.0.14 to fix esbuild vulnerability

## [1.0.7] - 2025-11-27

### ✗ Bug Fixes

- **ci**: Create .npmrc with auth token for pnpm publish
- **ci**: Use npm publish with provenance instead of pnpm
- **ci**: Remove all pnpm dependencies, use npm only
- **tests**: Increase font rendering tolerance from 3px to 4px
- **ci**: Restore pnpm for CI, use npm only for publish

### ★ New Features

- Add git-cliff for automatic changelog generation

### Miscellaneous Tasks

- Bump version to 1.0.7
- Fix Prettier formatting in CHANGELOG.md

## [1.0.6] - 2025-11-26

### ✗ Bug Fixes

- Run Prettier on README.md to fix CI formatting check
- Format README with Prettier
- **types**: Add proper type assertions for SVGGraphicsElement in sbb-getbbox-extract

### ◆ Documentation

- Update README with svg-bbox command and improved installation guide
- Major README rewrite - library as primary focus ⚠ **BREAKING**
- Add visual comparison of bbox methods to README
- Add oval badge example to visual comparison in README
- Add Inkscape extraction to oval badge example
- Force white background for comparison table images
- Apply full white background theme to comparison table
- Fix comparison table to use equal column widths
- Add logos and standardize comparison table styling
- Use max-height for images and improve text row styling
- Enforce equal height for all comparison images
- Adjust image height to reasonable 70px for table display
- Preserve image aspect ratios with fixed height only
- Reduce logo row height to 20px for compact design
- Preserve aspect ratio for logo images
- Constrain logo row height to 30px total
- Use CSS style attributes for logo dimensions
- Remove height and padding constraints from logo row
- Add max-width to preserve logo aspect ratio
- Add max-width to comparison images for aspect ratio
- Use max-height instead of height for aspect ratio
- Enforce equal height with proper aspect ratio
- Scale images to fill column width with proper aspect ratio
- Enforce minimum height constraint for equal row height
- Fix aspect ratio preservation with height-based scaling
- Use object-fit contain to preserve aspect ratio
- FINALLY fix aspect ratio with simple height + width auto
- Simplify comparison table and fix text alignment
- Replace README logos with official SvgVisualBBox logos
- Improve comparison table with visual verdict row
- Increase verdict text size to 48px for better visibility
- Add color coding to verdict text matching emojis
- Use icon-only logo in comparison table for consistency
- Fix logo alignment and center platform names
- Brighten CORRECT text color to match ✅ emoji
- Increase logo size and fix oval badge aspect ratio
- Add bbox comparison example script and improve table links
- Add test_oval_badge.svg to examples folder
- Add missing sbb-getbbox-extract tool and reorganize features
- Simplify README - clearer library/tools separation
- Simplify comparison descriptions

### ★ New Features

- Add svg-bbox main CLI entry point
- Add sbb-getbbox-extract tool for Chrome .getBBox() extraction

### Miscellaneous Tasks

- Add *_dev/ pattern to gitignore and npmignore
- Repository maintenance and improvements
- Add npm publish workflow
- Bump version to 1.0.4
- Bump version to 1.0.5

## [1.0.3] - 2025-11-26

### ✗ Bug Fixes

- Correct ESLint indentation errors
- Resolve all TypeScript type checking errors
- Move all test temp files from /tmp to project directories
- **ci**: Update pnpm version to 9 in GitHub Actions
- Comment out NPM_TOKEN line in .npmrc for local publishing
- Move browser-based tests from unit to integration directory
- **ci**: Add --no-sandbox flag to Puppeteer launch in integration tests
- **e2e**: Fix Playwright ESM import error by using CommonJS for E2E tests
- **e2e**: Fix temp directory race conditions in E2E tests
- **test**: Increase sbb-comparer timeout for CI environments
- **core**: Fix <use> element and SVG root rendering bugs
- **types**: Add type cast for cloneNode to satisfy TypeScript
- **security**: Add shell metacharacter validation for batch file paths
- **lint**: Remove duplicate SHELL_METACHARACTERS export
- Use proper error classes in validateFilePath for consistent stderr output
- **tests**: Use semicolon instead of $() to avoid shell expansion in tests
- **tests**: Replace backticks with pipe to avoid shell expansion
- **tests**: Use ampersand instead of semicolon for shell metacharacter test
- **tests**: Skip html-preview-structure tests on Node 18
- **lint**: Remove unused skipOnNode18 variable
- **tests**: Use pipe character for text-to-path test - same as comparer
- **tests**: Use dynamic import to prevent jsdom loading on Node 18
- **format**: Run Prettier on html-preview-structure.test.js
- **ci**: Resolve integration test failures on CI
- **coverage**: Configure coverage for server-side code only

### ◆ Documentation

- **core**: Add comprehensive lessons-learned comments
- **core**: Enhanced wrong vs. right solution documentation

### ★ New Features

- Add npm registry authentication to .npmrc for CI/CD

### Miscellaneous Tasks

- Bump version to 1.0.2
- Apply prettier formatting to all files
- Rebuild minified file
- Add .prettierignore and format files
- Format config files and rebuild minified
- Remove obsolete afterAll hook comment from showTrueBBoxBorder test
- Upgrade Playwright to 1.57.0
- Format security-utils.cjs with Prettier

### ◇ Styling

- **e2e**: Fix ESLint arrow-body-style warnings in E2E tests

## [1.0.2] - 2025-11-26

### ✗ Bug Fixes

- Resolve vertical shift bug in sbb-comparer viewBox handling
- Ensure all 3 Inkscape tools match exact Python defaults

### ◆ Documentation

- Style package name with large centered HTML heading
- Update package description to emphasize reliability
- Rewrite 'What is this?' section with problem-solution format
- Add 'What can SVG-BBOX toolkit do for you?' section
- Update SECURITY.md with current progress (1/6 tools complete)
- Update SECURITY.md - 4/6 tools complete (66.7%)
- Add clarifying comments on viewBox preservation in renderSvgToPng
- Add Inkscape tools section to README with accuracy warnings
- Add comprehensive Inkscape parameter comments to all tools
- Add comprehensive npm publish checklist and update CHANGELOG
- Add CDN usage examples to README

### ★ New Features

- Add sbb-comparer tool for visual SVG comparison
- Add HTML comparison report to sbb-comparer
- Enhance HTML comparison report with dark mode and branding
- Add comprehensive tooltips to HTML comparison report
- Improve sbb-comparer HTML tooltips and fix SVG border sizing
- Add browser API with showTrueBBoxBorder() function and comprehensive documentation
- Add setViewBoxOnObjects() for viewBox reframing
- Apply comprehensive security fixes to sbb-getbbox.cjs
- Apply comprehensive security fixes to sbb-fix-viewbox.cjs
- Apply comprehensive security fixes to sbb-render.cjs
- Apply comprehensive security fixes to sbb-test.cjs
- Apply comprehensive security fixes to sbb-comparer.cjs
- Apply comprehensive security fixes to sbb-extractor.cjs
- Add sbb-text-to-path.cjs - cross-platform Inkscape text-to-path converter
- Add batch processing and automatic comparison to sbb-text-to-path.cjs
- Add batch comparison support to sbb-comparer
- Add sbb-inkscape-extract and sbb-inkscape-exportpng tools
- Enhance sbb-inkscape-exportpng with comprehensive PNG export options
- Add sbb-inkscape-svg2png simple SVG to PNG converter
- Add CDN distribution support with minified build

### Miscellaneous Tasks

- Bump version to 1.0.1
- Add diff PNG patterns to .gitignore
- Remove accidentally committed diff PNG files
- Configure Inkscape tools for npm packaging
- Fix eslint config and reduce lint errors (289→132)
- Partial lint error fixes (132→120 errors)
- Major lint error reduction (132→101 errors, 65% total reduction)
- Prepare for v1.0.2 publication - Security fixes and documentation

### ↻ Code Refactoring

- Rename sbb-export to sbb-extractor
- Improve option naming and add symbol resolution
- Comprehensive test improvement - modularization, cross-platform, error handling
- Rename sbb-text-to-path to sbb-inkscape-text2path
- Consolidate to 3 Inkscape tools, rename exportpng to svg2png

### ● Security

- Add comprehensive security infrastructure and audit findings

### ✓ Testing

- Add comprehensive tests for sbb-comparer
- Add comprehensive E2E tests for showTrueBBoxBorder()
- Apply 5 edge cases to ALL test scenarios
- Refactor setViewBoxOnObjects tests to use 5 edge cases
- Add comprehensive security test suite
- Add integration tests for all 3 Inkscape tools

## [1.0.1] - 2025-11-24

### ✗ Bug Fixes

- Rename export-svg-objects.js to .cjs for ES module compatibility
- Scale SVG preview containers to preserve aspect ratio
- Set SVG width/height to match viewBox dimensions
- Report bbox measurement failures instead of silent defaults
- Increase MAX_CANVAS_DIMENSION to ensure consistent pixel-to-unit scaling
- Remove viewBox constraints from hidden SVG container in HTML previews
- Remove width/height attributes from HTML preview SVGs
- Rewrite HTML preview tests to use SvgVisualBBox library
- Make E2E tests compatible with Playwright 1.56 ESM API
- Complete E2E test suite implementation and validation fixes
- Remove obsolete bash script for Windows cross-platform compatibility
- Improve Windows compatibility for file paths with spaces

### ◆ Documentation

- Document root cause of HTML preview transform bug
- Expand HTML preview transform bug documentation with testing details
- Add comprehensive documentation for HTML preview border solution
- Add getbbox.cjs documentation to README
- Improve help screens for all CLI tools
- Fix README to use correct sbb-* command names
- Add comprehensive cross-platform compatibility section

### ★ New Features

- Add maximum detail to all error messages
- Add auto-generated ID warnings to all error messages
- Automatically save debug SVG files on auto-ID errors
- Add --auto-open flag to automatically open HTML in browser
- Add --auto-open to all visual output tools
- Enforce Chrome/Chromium-only browser usage with comprehensive testing
- Add getbbox.cjs - CLI utility for computing visual bounding boxes
- Add sprite sheet detection to getbbox.cjs
- Add sprite sheet detection to export-svg-objects.cjs
- Add comprehensive version management system

### Miscellaneous Tasks

- Update dependencies for Playwright E2E tests
- Prepare repository for npm publication
- Prepare repository for GitHub and npm publication

### ✓ Testing

- Add comprehensive HTML preview rendering tests with all faulty methods documented
- Rewrite tests to use runtime font detection (no hardcoded fonts)
- Add comprehensive Playwright E2E tests for HTML list interactive features

<!-- generated by git-cliff -->
