/**
 * @file Tests for ensure-browser.cjs - Browser detection and download logic
 *
 * WHY every env change goes through vi.stubEnv and is undone in a file-level
 * afterEach: an earlier version deleted SVG_BBOX_SKIP_BROWSER_DOWNLOAD and
 * SVG_BBOX_BROWSER_PATH with `delete process.env.X`, so the integration block
 * at the bottom ran with neither set and launchSecureBrowser() downloaded
 * Chrome into the real ~/.cache/puppeteer. Detection tests are hermetic: they
 * inject platform, home, env, the bundled-browser lookup and the download
 * function, and only accept executables under a temp directory.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

// We need to import the module dynamically to allow mocking
let ensureBrowser;

/** @type {string} */
let tmpRoot;
let scenarioCounter = 0;

// WHY skipped on Windows: the scenario tests fake a Linux machine (posix
// paths, ':'-separated PATH) out of real temp files, which are C:\\ paths there.
const describeUnix = process.platform === 'win32' ? describe.skip : describe;

/**
 * Create a fake browser executable that prints a version line.
 * @param {string} file - Absolute path of the fake executable
 * @returns {string} The same path
 */
function makeExecutable(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '#!/bin/sh\necho "Fake Browser 1.2.3"\n');
  fs.chmodSync(file, 0o755);
  return file;
}

/**
 * Executable check that ignores everything outside the temp directory, so
 * real browsers on the test machine (or a CI runner) never leak into results.
 * @param {string} p - Path to check
 * @returns {string|null}
 */
function hermeticResolve(p) {
  return p.startsWith(tmpRoot) ? ensureBrowser.resolveExecutablePath(p) : null;
}

/**
 * A fresh fake machine: its own bin dir (the only PATH entry) and home dir.
 * opts() builds hermetic detection options for it.
 */
function scenario() {
  scenarioCounter += 1;
  const root = path.join(tmpRoot, `s${scenarioCounter}`);
  const bin = path.join(root, 'bin');
  const home = path.join(root, 'home');
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  return {
    root,
    bin,
    home,
    /**
     * @param {Record<string, string>} [env]
     * @param {object} [extra]
     */
    opts(env = {}, extra = {}) {
      return {
        platform: 'linux',
        home,
        env: { PATH: bin, ...env },
        bundled: () => null,
        resolveExecutable: hermeticResolve,
        ...extra
      };
    }
  };
}

beforeAll(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sbb-ensure-browser-'));
});

afterAll(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('ensure-browser', () => {
  beforeEach(async () => {
    // Reset module cache and reload
    vi.resetModules();
    ensureBrowser = await import('../../lib/ensure-browser.cjs');
  });

  describe('CHROME_PATHS and CHROMIUM_PATHS', () => {
    it('should have paths defined for all supported platforms', () => {
      const supportedPlatforms = ['darwin', 'linux', 'win32', 'openbsd', 'freebsd'];

      for (const platform of supportedPlatforms) {
        expect(ensureBrowser.CHROME_PATHS[platform]).toBeDefined();
        expect(Array.isArray(ensureBrowser.CHROME_PATHS[platform])).toBe(true);
        expect(ensureBrowser.CHROME_PATHS[platform].length).toBeGreaterThan(0);

        expect(ensureBrowser.CHROMIUM_PATHS[platform]).toBeDefined();
        expect(Array.isArray(ensureBrowser.CHROMIUM_PATHS[platform])).toBe(true);
        expect(ensureBrowser.CHROMIUM_PATHS[platform].length).toBeGreaterThan(0);
      }
    });

    it('should have valid path formats for darwin', () => {
      const chromePaths = ensureBrowser.CHROME_PATHS.darwin;
      expect(chromePaths.some((p) => p.includes('/Applications/'))).toBe(true);
      expect(chromePaths.some((p) => p.includes('Google Chrome'))).toBe(true);
    });

    it('should have valid path formats for linux', () => {
      const chromePaths = ensureBrowser.CHROME_PATHS.linux;
      expect(chromePaths.some((p) => p.startsWith('/usr/bin/'))).toBe(true);

      const chromiumPaths = ensureBrowser.CHROMIUM_PATHS.linux;
      expect(chromiumPaths.some((p) => p.includes('chromium'))).toBe(true);
    });

    it('should have valid path formats for win32', () => {
      const chromePaths = ensureBrowser.CHROME_PATHS.win32;
      expect(chromePaths.some((p) => p.includes('\\Google\\Chrome\\'))).toBe(true);
    });

    it('should have valid path formats for BSD systems', () => {
      const openbsdChrome = ensureBrowser.CHROME_PATHS.openbsd;
      const freebsdChrome = ensureBrowser.CHROME_PATHS.freebsd;

      expect(openbsdChrome.some((p) => p.startsWith('/usr/local/'))).toBe(true);
      expect(freebsdChrome.some((p) => p.startsWith('/usr/local/'))).toBe(true);
    });
  });

  describe('BROWSER_IDS', () => {
    it('should list every supported Chromium-family browser id in table order', () => {
      expect(ensureBrowser.BROWSER_IDS).toEqual([
        'chrome',
        'chrome-beta',
        'chrome-dev',
        'chrome-canary',
        'chromium',
        'brave',
        'brave-beta',
        'brave-nightly',
        'edge',
        'edge-beta',
        'edge-dev',
        'vivaldi',
        'opera',
        'arc'
      ]);
    });

    it('should give every id candidate paths on macOS, and Brave the verified one', () => {
      const candidates = ensureBrowser.getBrowserCandidates({
        platform: 'darwin',
        home: '/fake-home',
        env: {}
      });
      for (const candidate of candidates) {
        expect(candidate.paths.length).toBeGreaterThan(0);
        expect(typeof candidate.label).toBe('string');
      }
      const brave = candidates.find((c) => c.id === 'brave');
      expect(brave.paths).toContain('/Applications/Brave Browser.app/Contents/MacOS/Brave Browser');
      expect(brave.paths).toContain(
        '/fake-home/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
      );
    });

    it('should build Windows paths from LOCALAPPDATA, PROGRAMFILES and PROGRAMFILES(X86)', () => {
      const candidates = ensureBrowser.getBrowserCandidates({
        platform: 'win32',
        home: 'C:\\Users\\someone',
        env: {
          LOCALAPPDATA: 'C:\\Users\\someone\\AppData\\Local',
          PROGRAMFILES: 'C:\\Program Files',
          'PROGRAMFILES(X86)': 'C:\\Program Files (x86)'
        }
      });
      const brave = candidates.find((c) => c.id === 'brave');
      expect(brave.paths).toContain(
        'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe'
      );
      const edge = candidates.find((c) => c.id === 'edge');
      expect(edge.paths).toContain(
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
      );
    });

    it('should look up Linux names on PATH and in /opt', () => {
      const candidates = ensureBrowser.getBrowserCandidates({
        platform: 'linux',
        home: '/home/someone',
        env: { PATH: '/usr/local/bin:/usr/bin' }
      });
      const brave = candidates.find((c) => c.id === 'brave');
      expect(brave.paths).toContain('/usr/bin/brave-browser');
      expect(brave.paths.some((p) => p.startsWith('/opt/'))).toBe(true);
    });
  });

  describe('isDownloadDisabled', () => {
    it('should return false when env var is not set', () => {
      expect(ensureBrowser.isDownloadDisabled({})).toBe(false);
    });

    it('should return true when env var is "1"', () => {
      expect(ensureBrowser.isDownloadDisabled({ SVG_BBOX_SKIP_BROWSER_DOWNLOAD: '1' })).toBe(true);
    });

    it('should return true when env var is "true"', () => {
      expect(ensureBrowser.isDownloadDisabled({ SVG_BBOX_SKIP_BROWSER_DOWNLOAD: 'true' })).toBe(
        true
      );
    });

    it('should return false for other values', () => {
      expect(ensureBrowser.isDownloadDisabled({ SVG_BBOX_SKIP_BROWSER_DOWNLOAD: 'false' })).toBe(
        false
      );
    });

    it('should read process.env by default', () => {
      vi.stubEnv('SVG_BBOX_SKIP_BROWSER_DOWNLOAD', '1');
      expect(ensureBrowser.isDownloadDisabled()).toBe(true);
    });
  });

  describe('getUserSpecifiedBrowserPath', () => {
    it('should return null when no env vars are set', () => {
      expect(ensureBrowser.getUserSpecifiedBrowserPath({})).toBeNull();
    });

    it('should return SVG_BBOX_BROWSER_PATH when set', () => {
      expect(
        ensureBrowser.getUserSpecifiedBrowserPath({ SVG_BBOX_BROWSER_PATH: '/custom/chrome' })
      ).toBe('/custom/chrome');
    });

    it('should prefer SVG_BBOX_BROWSER_PATH over PUPPETEER_EXECUTABLE_PATH', () => {
      expect(
        ensureBrowser.getUserSpecifiedBrowserPath({
          SVG_BBOX_BROWSER_PATH: '/svg-bbox/chrome',
          PUPPETEER_EXECUTABLE_PATH: '/puppeteer/chrome'
        })
      ).toBe('/svg-bbox/chrome');
    });

    it('should fall back to PUPPETEER_EXECUTABLE_PATH and ignore CHROME_PATH/CHROME_BIN', () => {
      // WHY: CHROME_PATH/CHROME_BIN rank below the bundled browser in
      // findBrowser(), so they are not a user override.
      expect(
        ensureBrowser.getUserSpecifiedBrowserPath({
          PUPPETEER_EXECUTABLE_PATH: '/puppeteer/chrome',
          CHROME_PATH: '/chrome-path/chrome'
        })
      ).toBe('/puppeteer/chrome');
      expect(
        ensureBrowser.getUserSpecifiedBrowserPath({
          CHROME_PATH: '/chrome-path/chrome',
          CHROME_BIN: '/chrome-bin/chrome'
        })
      ).toBeNull();
    });
  });

  describe('resolveExecutablePath', () => {
    it('should return null for empty path', () => {
      expect(ensureBrowser.resolveExecutablePath('')).toBeNull();
      expect(ensureBrowser.resolveExecutablePath(null)).toBeNull();
      expect(ensureBrowser.resolveExecutablePath(undefined)).toBeNull();
    });

    it('should return null for non-existent path', () => {
      expect(ensureBrowser.resolveExecutablePath('/nonexistent/path')).toBeNull();
    });

    it('should return null for directory path', () => {
      expect(ensureBrowser.resolveExecutablePath(os.tmpdir())).toBeNull();
    });

    it('should resolve valid executable path', () => {
      // node executable should always exist and be executable
      const nodePath = process.execPath;
      const resolved = ensureBrowser.resolveExecutablePath(nodePath);
      expect(resolved).not.toBeNull();
      expect(fs.existsSync(resolved)).toBe(true);
    });
  });

  describe('validateBrowserPath', () => {
    it('should return invalid for empty path', () => {
      const result = ensureBrowser.validateBrowserPath('');
      expect(result.valid).toBe(false);
      expect(result.error).toContain('empty');
    });

    it('should return invalid for non-existent path', () => {
      const result = ensureBrowser.validateBrowserPath('/nonexistent/browser');
      expect(result.valid).toBe(false);
      expect(result.error).toContain('not found');
    });

    it('should return invalid for directory', () => {
      const result = ensureBrowser.validateBrowserPath(os.tmpdir());
      expect(result.valid).toBe(false);
      expect(result.error).toContain('Not a file');
    });

    it('should return valid for node executable', () => {
      const result = ensureBrowser.validateBrowserPath(process.execPath);
      expect(result.valid).toBe(true);
      expect(result.error).toBeUndefined();
    });
  });

  describeUnix('listBrowsers', () => {
    it('should return every installed browser with id, label, path and source', () => {
      const s = scenario();
      const chrome = makeExecutable(path.join(s.bin, 'google-chrome'));
      const brave = makeExecutable(path.join(s.bin, 'brave-browser'));
      const edge = makeExecutable(path.join(s.bin, 'microsoft-edge'));

      const list = ensureBrowser.listBrowsers(s.opts());

      expect(list.map((b) => b.id)).toEqual(['chrome', 'brave', 'edge']);
      expect(list.map((b) => b.path)).toEqual([chrome, brave, edge]);
      for (const b of list) {
        expect(b.source).toBe('system');
        expect(typeof b.label).toBe('string');
        expect(b.label.length).toBeGreaterThan(0);
      }
    });

    it('should find a macOS browser in ~/Applications', () => {
      const s = scenario();
      const brave = makeExecutable(
        path.join(s.home, 'Applications/Brave Browser.app/Contents/MacOS/Brave Browser')
      );

      const list = ensureBrowser.listBrowsers(s.opts({}, { platform: 'darwin', env: {} }));

      expect(list).toEqual([
        { id: 'brave', label: expect.any(String), path: brave, source: 'system' }
      ]);
    });

    it('should include explicit, bundled and Playwright browsers', () => {
      const s = scenario();
      const explicit = makeExecutable(path.join(s.root, 'custom', 'my-browser'));
      const bundled = makeExecutable(path.join(s.root, 'puppeteer', 'chrome'));
      const pw = makeExecutable(path.join(s.root, 'pw', 'chromium-1200', 'chrome-linux', 'chrome'));

      const list = ensureBrowser.listBrowsers(
        s.opts(
          { CHROME_BIN: explicit, PLAYWRIGHT_BROWSERS_PATH: path.join(s.root, 'pw') },
          { bundled: () => bundled }
        )
      );

      // Listed in precedence order: CHROME_BIN ranks below the bundled browser.
      expect(list.map((b) => [b.source, b.path])).toEqual([
        ['puppeteer', bundled],
        ['user-specified', explicit],
        ['playwright', pw]
      ]);
    });

    it('should return an empty list when nothing is installed', () => {
      const s = scenario();
      expect(ensureBrowser.listBrowsers(s.opts())).toEqual([]);
    });
  });

  describeUnix('findBrowser', () => {
    it('should return browser info with path, source, id and label', () => {
      const browser = ensureBrowser.findBrowser();

      if (browser) {
        expect(typeof browser.path).toBe('string');
        expect(typeof browser.id).toBe('string');
        expect(typeof browser.label).toBe('string');
        expect(['puppeteer', 'system', 'user-specified', 'user-selected', 'playwright']).toContain(
          browser.source
        );
      }
    });

    it('should return null when nothing is installed', () => {
      const s = scenario();
      expect(ensureBrowser.findBrowser(s.opts())).toBeNull();
    });

    it('should pick system browsers in table order, not PATH order', () => {
      const s = scenario();
      makeExecutable(path.join(s.bin, 'brave-browser'));
      const chromium = makeExecutable(path.join(s.bin, 'chromium'));

      const found = ensureBrowser.findBrowser(s.opts());

      expect(found).toEqual({
        path: chromium,
        source: 'system',
        id: 'chromium',
        label: expect.any(String)
      });
    });

    it('should find Brave when it is the only browser', () => {
      const s = scenario();
      const brave = makeExecutable(path.join(s.bin, 'brave-browser'));

      const found = ensureBrowser.findBrowser(s.opts());

      expect(found.id).toBe('brave');
      expect(found.path).toBe(brave);
    });

    it('should rank PATH vars > SVG_BBOX_BROWSER > bundled > CHROME_PATH > CHROME_BIN > system', () => {
      // WHY CHROME_PATH/CHROME_BIN rank below the bundled browser (parent
      // decision, overrides the card): CI runners export CHROME_BIN, and the
      // tests must not silently switch from Puppeteer's pinned Chrome.
      const s = scenario();
      /** @type {Record<string, string>} */
      const env = {};
      for (const name of [
        'SVG_BBOX_BROWSER_PATH',
        'PUPPETEER_EXECUTABLE_PATH',
        'CHROME_PATH',
        'CHROME_BIN'
      ]) {
        env[name] = makeExecutable(path.join(s.root, name, 'browser'));
      }
      env.SVG_BBOX_BROWSER = 'brave';
      const chrome = makeExecutable(path.join(s.bin, 'google-chrome'));
      const brave = makeExecutable(path.join(s.bin, 'brave-browser'));
      let bundled = makeExecutable(path.join(s.root, 'puppeteer', 'chrome'));
      const find = () => ensureBrowser.findBrowser(s.opts({ ...env }, { bundled: () => bundled }));

      expect(find()).toMatchObject({ path: env.SVG_BBOX_BROWSER_PATH, source: 'user-specified' });
      delete env.SVG_BBOX_BROWSER_PATH;
      expect(find()).toMatchObject({
        path: env.PUPPETEER_EXECUTABLE_PATH,
        source: 'user-specified'
      });
      delete env.PUPPETEER_EXECUTABLE_PATH;
      expect(find()).toMatchObject({ path: brave, source: 'user-selected', id: 'brave' });
      delete env.SVG_BBOX_BROWSER;
      expect(find()).toMatchObject({ path: bundled, source: 'puppeteer' });
      bundled = null;
      expect(find()).toMatchObject({ path: env.CHROME_PATH, source: 'user-specified' });
      delete env.CHROME_PATH;
      expect(find()).toMatchObject({ path: env.CHROME_BIN, source: 'user-specified' });
      delete env.CHROME_BIN;
      expect(find()).toMatchObject({ path: chrome, source: 'system', id: 'chrome' });
    });

    it('should report the table id of an explicit path that matches a known browser', () => {
      const s = scenario();
      const brave = makeExecutable(path.join(s.bin, 'brave-browser'));

      const found = ensureBrowser.findBrowser(s.opts({ CHROME_PATH: brave }));

      expect(found).toMatchObject({ path: brave, source: 'user-specified', id: 'brave' });
    });

    it('should prefer SVG_BBOX_BROWSER over the bundled and earlier system browsers', () => {
      const s = scenario();
      makeExecutable(path.join(s.bin, 'google-chrome'));
      const brave = makeExecutable(path.join(s.bin, 'brave-browser'));
      const bundled = makeExecutable(path.join(s.root, 'puppeteer', 'chrome'));

      const found = ensureBrowser.findBrowser(
        s.opts({ SVG_BBOX_BROWSER: 'brave' }, { bundled: () => bundled })
      );

      expect(found).toMatchObject({ path: brave, source: 'user-selected', id: 'brave' });
    });

    it('should prefer the Puppeteer bundled browser over system browsers', () => {
      const s = scenario();
      makeExecutable(path.join(s.bin, 'google-chrome'));
      const bundled = makeExecutable(path.join(s.root, 'puppeteer', 'chrome'));

      const found = ensureBrowser.findBrowser(s.opts({}, { bundled: () => bundled }));

      expect(found).toMatchObject({ path: bundled, source: 'puppeteer' });
    });

    it('should prefer system browsers over the Playwright cache, and use it as last resort', () => {
      const s = scenario();
      const pwRoot = path.join(s.root, 'pw');
      makeExecutable(path.join(pwRoot, 'chromium-1100', 'chrome-linux', 'chrome'));
      const newest = makeExecutable(path.join(pwRoot, 'chromium-1200', 'chrome-linux', 'chrome'));

      const lastResort = ensureBrowser.findBrowser(s.opts({ PLAYWRIGHT_BROWSERS_PATH: pwRoot }));
      expect(lastResort).toMatchObject({ path: newest, source: 'playwright' });

      const brave = makeExecutable(path.join(s.bin, 'brave-browser'));
      const system = ensureBrowser.findBrowser(s.opts({ PLAYWRIGHT_BROWSERS_PATH: pwRoot }));
      expect(system).toMatchObject({ path: brave, source: 'system' });
    });

    it('should warn and continue when an absolute explicit path does not exist', () => {
      const s = scenario();
      const chromeBin = makeExecutable(path.join(s.root, 'chrome-bin', 'browser'));
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const found = ensureBrowser.findBrowser(
        s.opts({
          SVG_BBOX_BROWSER_PATH: path.join(s.root, 'missing', 'browser'),
          CHROME_BIN: chromeBin
        })
      );

      expect(found.path).toBe(chromeBin);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toContain('SVG_BBOX_BROWSER_PATH');
    });

    it('should reject a relative explicit path with a clear error', () => {
      const s = scenario();
      expect(() =>
        ensureBrowser.findBrowser(s.opts({ PUPPETEER_EXECUTABLE_PATH: 'bin/chrome' }))
      ).toThrow(/PUPPETEER_EXECUTABLE_PATH.*absolute path.*bin\/chrome/);
    });

    it('should warn and skip a relative CHROME_PATH or CHROME_BIN instead of throwing', () => {
      // WHY: svg-bbox does not own these generic variables; another tool may
      // set CHROME_BIN=chromium, which must not break every svg-bbox launch.
      const s = scenario();
      const brave = makeExecutable(path.join(s.bin, 'brave-browser'));
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      const found = ensureBrowser.findBrowser(
        s.opts({ CHROME_PATH: 'bin/chrome', CHROME_BIN: 'chromium' })
      );

      expect(found).toMatchObject({ path: brave, source: 'system' });
      expect(warn).toHaveBeenCalledTimes(2);
      expect(String(warn.mock.calls[0][0])).toContain('CHROME_PATH');
      expect(String(warn.mock.calls[1][0])).toContain('CHROME_BIN');
    });

    it('should reject an unknown SVG_BBOX_BROWSER id and list the valid ids', () => {
      const s = scenario();
      expect(() => ensureBrowser.findBrowser(s.opts({ SVG_BBOX_BROWSER: 'netscape' }))).toThrow(
        /netscape[\s\S]*chrome, chrome-beta, chrome-dev, chrome-canary, chromium, brave/
      );
    });

    it('should reject a known SVG_BBOX_BROWSER id that is not installed and list the ids', () => {
      const s = scenario();
      makeExecutable(path.join(s.bin, 'brave-browser'));
      expect(() => ensureBrowser.findBrowser(s.opts({ SVG_BBOX_BROWSER: 'vivaldi' }))).toThrow(
        /vivaldi.*not installed[\s\S]*Valid ids: chrome/
      );
    });
  });

  describeUnix('ensureBrowserSync and ensureBrowser never download when a browser is found', () => {
    it('should not call the downloader when a system browser exists', () => {
      const s = scenario();
      makeExecutable(path.join(s.bin, 'brave-browser'));
      const download = vi.fn(() => true);

      expect(ensureBrowser.ensureBrowserSync(s.opts({}, { download }))).toBe(true);
      expect(download).not.toHaveBeenCalled();
    });

    it('should call the downloader only when nothing is found', () => {
      const s = scenario();
      const download = vi.fn(() => false);

      expect(ensureBrowser.ensureBrowserSync(s.opts({}, { download }))).toBe(false);
      expect(download).toHaveBeenCalledTimes(1);
    });

    it('should not download when the browser selection is invalid', () => {
      const s = scenario();
      const download = vi.fn(() => true);

      expect(() =>
        ensureBrowser.ensureBrowserSync(s.opts({ SVG_BBOX_BROWSER: 'netscape' }, { download }))
      ).toThrow(/netscape/);
      expect(download).not.toHaveBeenCalled();
    });

    it('should not call the async downloader when a system browser exists', async () => {
      const s = scenario();
      makeExecutable(path.join(s.bin, 'brave-browser'));
      const download = vi.fn(async () => true);

      await expect(ensureBrowser.ensureBrowser(s.opts({}, { download }))).resolves.toBe(true);
      expect(download).not.toHaveBeenCalled();
    });
  });

  describe('getBrowserVersion', () => {
    it.skipIf(process.platform === 'win32')('should return the first line of --version', () => {
      const s = scenario();
      const fake = makeExecutable(path.join(s.bin, 'fake-browser'));
      expect(ensureBrowser.getBrowserVersion(fake)).toBe('Fake Browser 1.2.3');
    });

    it('should return null when the executable cannot run', () => {
      expect(ensureBrowser.getBrowserVersion('/nonexistent/browser')).toBeNull();
    });

    it('should read the Windows version from the versioned folder without launching', () => {
      // WHY: Chromium's Windows executables do not print --version (they start
      // the browser), so the version comes from Application\\<version>\\.
      const s = scenario();
      const appDir = path.join(s.root, 'Application');
      fs.mkdirSync(path.join(appDir, '119.0.6045.105'), { recursive: true });
      fs.mkdirSync(path.join(appDir, '120.0.6099.71'), { recursive: true });
      fs.mkdirSync(path.join(appDir, 'SetupMetrics'), { recursive: true });
      const exe = makeExecutable(path.join(appDir, 'chrome.exe'));
      fs.writeFileSync(exe, '#!/bin/sh\ntouch "$0.launched"\n');

      expect(ensureBrowser.getBrowserVersion(exe, 5000, 'win32')).toBe('120.0.6099.71');
      expect(fs.existsSync(`${exe}.launched`)).toBe(false);
    });

    it('should return null on Windows when no versioned folder exists', () => {
      const s = scenario();
      const exe = makeExecutable(path.join(s.root, 'NoVersion', 'chrome.exe'));
      expect(ensureBrowser.getBrowserVersion(exe, 5000, 'win32')).toBeNull();
    });
  });

  describe('isBrowserInstalled', () => {
    it('should return boolean', () => {
      const result = ensureBrowser.isBrowserInstalled();
      expect(typeof result).toBe('boolean');
    });
  });

  describe('getBrowserPath', () => {
    it('should return string or null', () => {
      const result = ensureBrowser.getBrowserPath();
      expect(result === null || typeof result === 'string').toBe(true);
    });
  });

  describe('getBrowserStatus', () => {
    it('should return status object with all required fields', () => {
      const status = ensureBrowser.getBrowserStatus();

      expect(status).toHaveProperty('installed');
      expect(status).toHaveProperty('path');
      expect(status).toHaveProperty('source');
      expect(status).toHaveProperty('downloadDisabled');

      expect(typeof status.installed).toBe('boolean');
      expect(typeof status.downloadDisabled).toBe('boolean');
    });

    it('should have consistent path and source values', () => {
      const status = ensureBrowser.getBrowserStatus();

      if (status.installed) {
        expect(status.path).not.toBeNull();
        expect(status.source).not.toBeNull();
      } else {
        expect(status.path).toBeNull();
        expect(status.source).toBeNull();
      }
    });
  });

  describe('configuration constants', () => {
    it('should have MAX_DOWNLOAD_RETRIES defined', () => {
      expect(ensureBrowser.MAX_DOWNLOAD_RETRIES).toBeDefined();
      expect(typeof ensureBrowser.MAX_DOWNLOAD_RETRIES).toBe('number');
      expect(ensureBrowser.MAX_DOWNLOAD_RETRIES).toBeGreaterThan(0);
    });

    it('should have RETRY_DELAY_MS defined', () => {
      expect(ensureBrowser.RETRY_DELAY_MS).toBeDefined();
      expect(typeof ensureBrowser.RETRY_DELAY_MS).toBe('number');
      expect(ensureBrowser.RETRY_DELAY_MS).toBeGreaterThan(0);
    });
  });

  describe('findSystemChrome', () => {
    it('should return string or null', () => {
      const result = ensureBrowser.findSystemChrome();
      expect(result === null || typeof result === 'string').toBe(true);
    });
  });

  describe('findSystemChromium', () => {
    it('should return string or null', () => {
      const result = ensureBrowser.findSystemChromium();
      expect(result === null || typeof result === 'string').toBe(true);
    });
  });

  describe('getPuppeteerBrowserPath', () => {
    it('should return string or null', () => {
      const result = ensureBrowser.getPuppeteerBrowserPath();
      expect(result === null || typeof result === 'string').toBe(true);
    });

    // Regression (puppeteer 26 upgrade, TRDD-HYW6HHP5): puppeteer.executablePath()
    // became async, so the old code passed a Promise on and always returned null.
    // A fake browser at the computed cache path must now be found, by its path.
    it('should find a browser in PUPPETEER_CACHE_DIR at PUPPETEER_CHROME_VERSION', async () => {
      const { createRequire } = await import('module');
      const req = createRequire(import.meta.url);
      const { computeExecutablePath } = createRequire(req.resolve('puppeteer'))(
        '@puppeteer/browsers'
      );
      const cacheDir = path.join(tmpRoot, 'puppeteer-cache');
      const buildId = '999.0.0.0';
      const expected = computeExecutablePath({ cacheDir, browser: 'chrome', buildId });
      vi.stubEnv('PUPPETEER_CACHE_DIR', cacheDir);
      vi.stubEnv('PUPPETEER_CHROME_VERSION', buildId);

      expect(ensureBrowser.getPuppeteerBrowserPath()).toBeNull();

      makeExecutable(expected);
      expect(ensureBrowser.getPuppeteerBrowserPath()).toBe(expected);
    });
  });
});

/**
 * List the entries of the Puppeteer cache (read-only), or [] when absent.
 * @returns {string[]}
 */
function puppeteerCacheEntries() {
  const dir = process.env.PUPPETEER_CACHE_DIR || path.join(os.homedir(), '.cache', 'puppeteer');
  try {
    return fs.readdirSync(dir).sort();
  } catch {
    return [];
  }
}

describe('ensure-browser integration', () => {
  it('should detect at least one browser in test environment', async () => {
    const ensureBrowser = await import('../../lib/ensure-browser.cjs');

    // This test verifies the browser detection works on a real machine
    const browser = ensureBrowser.findBrowser();

    expect(browser).not.toBeNull();
    expect(browser.path).toBeDefined();
    expect(fs.existsSync(browser.path)).toBe(true);
  });

  it('should be able to launch browser with detected path without downloading', async (ctx) => {
    // WHY: never let this test reach downloadBrowserSync(); it used to install
    // Chrome into the real cache when an earlier test had deleted this variable.
    vi.stubEnv('SVG_BBOX_SKIP_BROWSER_DOWNLOAD', '1');
    const ensureBrowser = await import('../../lib/ensure-browser.cjs');
    if (ensureBrowser.findBrowser() === null) {
      ctx.skip();
      return;
    }

    const cacheBefore = puppeteerCacheEntries();
    const puppeteerUtils = await import('../../lib/puppeteer-utils.cjs');

    const browser = await puppeteerUtils.launchSecureBrowser();
    try {
      expect(browser).toBeDefined();

      const page = await browser.newPage();
      expect(page).toBeDefined();

      await page.setContent('<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40"/></svg>');

      const svgExists = await page.evaluate(() => document.querySelector('svg') !== null);
      expect(svgExists).toBe(true);
    } finally {
      await puppeteerUtils.closeBrowserSafely(browser);
    }

    expect(puppeteerCacheEntries()).toEqual(cacheBefore);
  });
});

describe('svg-bbox browsers command', () => {
  const cli = fileURLToPath(new URL('../../svg-bbox.cjs', import.meta.url));

  /**
   * Run 'svg-bbox browsers' with the browser-selection variables replaced.
   * @param {Record<string, string>} extraEnv
   */
  async function runBrowsers(extraEnv) {
    const { spawnSync } = await import('child_process');
    const env = { ...process.env, NO_COLOR: '1', SVG_BBOX_SKIP_BROWSER_DOWNLOAD: '1' };
    for (const name of [
      'SVG_BBOX_BROWSER_PATH',
      'PUPPETEER_EXECUTABLE_PATH',
      'CHROME_PATH',
      'CHROME_BIN',
      'SVG_BBOX_BROWSER',
      // WHY: global-setup exports SBB_BROWSER_WS to every test, and it would
      // change the backend line; each test sets the backend variables itself.
      'SBB_BROWSER_WS',
      'SVG_BBOX_BACKEND'
    ]) {
      delete env[name];
    }
    return spawnSync(process.execPath, [cli, 'browsers'], {
      env: { ...env, ...extraEnv },
      encoding: 'utf8',
      timeout: 120000
    });
  }

  it('should list the detected browser, mark it used and exit 0', async (ctx) => {
    const ensureBrowser = await import('../../lib/ensure-browser.cjs');
    const detected = ensureBrowser.findBrowser({
      env: {
        ...process.env,
        SVG_BBOX_BROWSER_PATH: '',
        PUPPETEER_EXECUTABLE_PATH: '',
        CHROME_PATH: '',
        CHROME_BIN: '',
        SVG_BBOX_BROWSER: ''
      }
    });
    if (detected === null) {
      ctx.skip();
      return;
    }

    const result = await runBrowsers({});

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(detected.path);
    expect(result.stdout).toContain(`Would use: ${detected.id}`);
    expect(result.stdout).toMatch(/version: /);
    expect(result.stdout).toMatch(/Debuggable browser on 127\.0\.0\.1:9222: /);
  });

  it('should still list browsers but exit 1 on an unknown SVG_BBOX_BROWSER id', async () => {
    const result = await runBrowsers({ SVG_BBOX_BROWSER: 'netscape' });

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('Installed browsers');
    expect(result.stdout + result.stderr).toMatch(
      /Unknown SVG_BBOX_BROWSER "netscape"\. Valid ids: chrome/
    );
  });

  // TRDD-HYW6HHP5: the backend line follows launchOrConnect's precedence,
  // SVG_BBOX_BACKEND, then SBB_BROWSER_WS, then puppeteer.
  it.each([
    [{}, 'Backend: puppeteer (default)'],
    [
      { SBB_BROWSER_WS: 'ws://127.0.0.1:1/devtools/browser/x' },
      'Backend: puppeteer-attach (SBB_BROWSER_WS)'
    ],
    [
      { SVG_BBOX_BACKEND: 'cdp', SBB_BROWSER_WS: 'ws://127.0.0.1:1/devtools/browser/x' },
      'Backend: cdp (SVG_BBOX_BACKEND)'
    ]
  ])('should print the backend a run would use (%o)', async (extraEnv, line) => {
    const result = await runBrowsers(extraEnv);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain(line);
  });

  it('should resolve the auto backend from the detected browser', async () => {
    const result = await runBrowsers({ SVG_BBOX_BACKEND: 'auto' });

    expect(result.status).toBe(0);
    // With a browser installed auto is puppeteer; cdp-attach needs none installed.
    const want = /Would use: none/.test(result.stdout)
      ? /auto -> (puppeteer|cdp-attach)/
      : /auto -> puppeteer/;
    expect(result.stdout).toMatch(/Backend: auto -> \S+ \(SVG_BBOX_BACKEND\)/);
    expect(result.stdout).toMatch(want);
  });

  it('should still list browsers but exit 1 on an unknown SVG_BBOX_BACKEND id', async () => {
    const result = await runBrowsers({ SVG_BBOX_BACKEND: 'bogus' });

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('Installed browsers');
    expect(result.stdout + result.stderr).toMatch(/Unknown backend "bogus"\. Valid ids: puppeteer/);
  });

  describe('probeDebuggableBrowser', () => {
    /** @type {import('http').Server[]} */
    const servers = [];

    afterEach(async () => {
      for (const srv of servers.splice(0)) {
        srv.closeAllConnections();
        await new Promise((resolve) => srv.close(resolve));
      }
    });

    /**
     * Start a stub /json/version server on a free port.
     * @param {(req: import('http').IncomingMessage, res: import('http').ServerResponse) => void} handler
     * @returns {Promise<string>} The /json/version URL
     */
    async function stub(handler) {
      const http = await import('http');
      const srv = http.createServer(handler);
      servers.push(srv);
      await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
      const { port } = /** @type {import('net').AddressInfo} */ (srv.address());
      return `http://127.0.0.1:${port}/json/version`;
    }

    async function loadCli() {
      // svg-bbox.cjs only runs main() when executed directly, so it can be imported.
      return import('../../svg-bbox.cjs');
    }

    it('should return the browser name and websocket URL from a debuggable browser', async () => {
      const { probeDebuggableBrowser } = await loadCli();
      const url = await stub((req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            Browser: 'StubBrowser/1.0',
            webSocketDebuggerUrl: 'ws://127.0.0.1:1/devtools/browser/x'
          })
        );
      });

      await expect(probeDebuggableBrowser(url, 2000)).resolves.toEqual({
        browser: 'StubBrowser/1.0',
        webSocketDebuggerUrl: 'ws://127.0.0.1:1/devtools/browser/x'
      });
    });

    it('should resolve null when the server sends headers and then stalls', async () => {
      const { probeDebuggableBrowser } = await loadCli();
      const url = await stub((req, res) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.write('{"Browser":');
      });

      const started = Date.now();
      await expect(probeDebuggableBrowser(url, 300)).resolves.toBeNull();
      expect(Date.now() - started).toBeLessThan(5000);
    });

    it('should resolve null when the server cuts the response mid-body', async () => {
      const { probeDebuggableBrowser } = await loadCli();
      const url = await stub((req, res) => {
        res.writeHead(200, { 'content-type': 'application/json', 'content-length': '100' });
        res.write('{"Browser":', () => res.socket?.destroy());
      });

      await expect(probeDebuggableBrowser(url, 5000)).resolves.toBeNull();
    });

    it('should resolve null on a non-200 answer and when nothing listens', async () => {
      const { probeDebuggableBrowser } = await loadCli();
      const url = await stub((req, res) => {
        res.writeHead(404);
        res.end('not found');
      });
      await expect(probeDebuggableBrowser(url, 2000)).resolves.toBeNull();

      const closedUrl = await stub(() => {});
      const srv = servers.pop();
      await new Promise((resolve) => srv.close(resolve));
      await expect(probeDebuggableBrowser(closedUrl, 2000)).resolves.toBeNull();
    });
  });
});
