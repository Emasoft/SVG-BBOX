/**
 * Integration Tests for sbb-inkscape-getbbox.cjs --inkscape-path flag
 *
 * Tests the custom Inkscape path functionality.
 * Tests that launch Inkscape run only when an Inkscape process is already
 * running (see tests/helpers/inkscape-running.js); otherwise they are skipped.
 */

import { describe, it, expect } from 'vitest';
import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';
import { CLI_TIMEOUT_MS } from '../../config/timeouts.js';
import { isInkscapeRunning } from '../helpers/inkscape-running.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const GETBBOX_PATH = path.join(__dirname, '../../sbb-inkscape-getbbox.cjs');
const FIXTURES_DIR = path.join(__dirname, '../fixtures');

// WHY CLI_TIMEOUT_MS * 3: Inkscape can take 10+ seconds to start on first run
// as it needs to build/load the font cache. Extra buffer for CI environments.
const INKSCAPE_TIMEOUT_MS = CLI_TIMEOUT_MS * 3;

// WHY gate on a RUNNING Inkscape, not an installed one: with 10 000+ fonts a
// cold Inkscape start takes minutes, so tests that launch it run only when
// Inkscape is already running (owner order, 2026-12-10). The old
// `inkscape --version` probe in beforeAll was removed because it launched
// Inkscape itself on every run of this file.
// WHY also require `inkscape` on PATH: the gated tests pass the bare command
// `--inkscape-path inkscape`, which the CLI executes as given. An Inkscape
// running from the .app bundle without a PATH entry must skip, not fail.
// `which`/`where` only search PATH; they never execute Inkscape.
const INKSCAPE_ON_PATH =
  spawnSync(process.platform === 'win32' ? 'where' : 'which', ['inkscape'], {
    stdio: 'ignore',
    timeout: 5000
  }).status === 0;
const INKSCAPE_RUNNING = isInkscapeRunning() && INKSCAPE_ON_PATH;

describe('sbb-inkscape-getbbox --inkscape-path flag', () => {
  describe('Help Message', () => {
    it('should include --inkscape-path option in help text', () => {
      const result = spawnSync('node', [GETBBOX_PATH, '--help'], {
        encoding: 'utf-8',
        timeout: 10000
      });

      expect(result.status).toBe(0);
      expect(result.stdout).toContain('--inkscape-path');
      expect(result.stdout).toContain('Specify custom Inkscape executable path');
    });

    it('should show example usage for --inkscape-path', () => {
      const result = spawnSync('node', [GETBBOX_PATH, '--help'], {
        encoding: 'utf-8',
        timeout: 10000
      });

      expect(result.status).toBe(0);
      // Check that examples include the flag
      expect(result.stdout).toContain('--inkscape-path /opt/homebrew/bin/inkscape');
    });
  });

  // WHY skipIf: these two tests launch the real Inkscape binary.
  describe.skipIf(!INKSCAPE_RUNNING)('Custom Inkscape Path Acceptance', () => {
    it('should accept --inkscape-path flag without error (valid path)', () => {
      const inputPath = path.join(FIXTURES_DIR, 'simple-rect.svg');
      const result = spawnSync('node', [GETBBOX_PATH, inputPath, '--inkscape-path', 'inkscape'], {
        encoding: 'utf-8',
        timeout: INKSCAPE_TIMEOUT_MS
      });

      // Should succeed when Inkscape is available and path is valid
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('WHOLE CONTENT');
    });

    it('should accept --inkscape-path=value syntax', () => {
      const inputPath = path.join(FIXTURES_DIR, 'simple-rect.svg');
      const result = spawnSync('node', [GETBBOX_PATH, inputPath, '--inkscape-path=inkscape'], {
        encoding: 'utf-8',
        timeout: INKSCAPE_TIMEOUT_MS
      });

      expect(result.status).toBe(0);
    });
  });

  describe('Invalid Inkscape Path Error Handling', () => {
    it('should produce helpful error for non-existent path', () => {
      const inputPath = path.join(FIXTURES_DIR, 'simple-rect.svg');
      const invalidPath = '/nonexistent/path/to/inkscape';

      const result = spawnSync('node', [GETBBOX_PATH, inputPath, '--inkscape-path', invalidPath], {
        encoding: 'utf-8',
        timeout: 15000
      });

      // Should fail with non-zero exit code
      expect(result.status).not.toBe(0);

      // Combined output (stderr or stdout) should contain helpful message
      const output = result.stderr + result.stdout;
      expect(output).toContain('Inkscape not found');
      expect(output).toContain(invalidPath);
      expect(output).toContain('not found');
    });

    it('should suggest using --inkscape-path when Inkscape not found', () => {
      const inputPath = path.join(FIXTURES_DIR, 'simple-rect.svg');
      const invalidPath = '/totally/fake/inkscape/binary';

      const result = spawnSync('node', [GETBBOX_PATH, inputPath, '--inkscape-path', invalidPath], {
        encoding: 'utf-8',
        timeout: 15000
      });

      const output = result.stderr + result.stdout;
      // Should suggest the flag in error message
      expect(output).toContain('--inkscape-path');
    });

    it('should show checked path in error output', () => {
      const inputPath = path.join(FIXTURES_DIR, 'simple-rect.svg');
      const invalidPath = '/custom/invalid/inkscape';

      const result = spawnSync('node', [GETBBOX_PATH, inputPath, '--inkscape-path', invalidPath], {
        encoding: 'utf-8',
        timeout: 15000
      });

      const output = result.stderr + result.stdout;
      // Should list the path that was checked
      expect(output).toContain(invalidPath);
      expect(output).toContain('Checked');
    });
  });
});
