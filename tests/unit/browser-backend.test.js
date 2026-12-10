/**
 * Backend selection, flag parsing, attach URL guard, auto mode and the
 * Undetectable flow (TRDD-UD8U4WOC). No browser is launched: the CDP attach is
 * injected and the Undetectable app is a mock HTTP server on loopback.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll } from 'vitest';
import http from 'http';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const backend = require('../../lib/browser-backend.cjs');

describe('resolveBackend precedence', () => {
  it('defaults to puppeteer', () => {
    expect(backend.resolveBackend({})).toEqual({ backend: 'puppeteer', source: 'default' });
  });

  it('lets SBB_BROWSER_WS force puppeteer-attach over the default', () => {
    expect(backend.resolveBackend({ SBB_BROWSER_WS: 'ws://127.0.0.1:1/x' })).toEqual({
      backend: 'puppeteer-attach',
      source: 'legacy'
    });
  });

  it('ranks SVG_BBOX_BACKEND above SBB_BROWSER_WS', () => {
    const env = { SVG_BBOX_BACKEND: 'cdp', SBB_BROWSER_WS: 'ws://127.0.0.1:1/x' };
    expect(backend.resolveBackend(env)).toEqual({ backend: 'cdp', source: 'explicit' });
  });

  it('ranks --backend above SVG_BBOX_BACKEND and removes it from argv', () => {
    const env = { SVG_BBOX_BACKEND: 'cdp' };
    const rest = backend.consumeBackendFlags(['a.svg', '--backend', 'launcher', '--quiet'], env);
    expect(rest).toEqual(['a.svg', '--quiet']);
    expect(backend.resolveBackend(env).backend).toBe('launcher');
  });

  it('rejects an unknown backend id from the flag and from the env', () => {
    expect(() => backend.consumeBackendFlags(['--backend=selenium'], {})).toThrow(
      /Unknown backend "selenium".*cdp-attach/s
    );
    expect(() => backend.resolveBackend({ SVG_BBOX_BACKEND: 'selenium' })).toThrow(
      /Unknown backend "selenium"/
    );
  });
});

describe('consumeBackendFlags', () => {
  it('parses every browser flag in both forms', () => {
    const env = {};
    const rest = backend.consumeBackendFlags(
      [
        '--cdp-url=http://127.0.0.1:9333',
        '--cdp-allow-remote',
        '--undetectable-profile',
        'abc',
        '--undetectable-keep-open',
        '--browser-path',
        '/x/browser',
        'in.svg'
      ],
      env
    );
    expect(rest).toEqual(['in.svg']);
    expect(env).toEqual({
      SVG_BBOX_CDP_URL: 'http://127.0.0.1:9333',
      SVG_BBOX_CDP_ALLOW_REMOTE: '1',
      SVG_BBOX_UNDETECTABLE_PROFILE: 'abc',
      SVG_BBOX_UNDETECTABLE_KEEP_OPEN: '1',
      SVG_BBOX_BROWSER_PATH: '/x/browser'
    });
  });

  it('makes --browser beat the path env vars and undoes it on the next call', () => {
    const env = { SVG_BBOX_BROWSER_PATH: '/env/browser', PUPPETEER_EXECUTABLE_PATH: '/env/p' };
    backend.consumeBackendFlags(['--browser', 'brave'], env);
    expect(env).toEqual({ SVG_BBOX_BROWSER: 'brave' });
    backend.consumeBackendFlags([], env);
    expect(env).toEqual({
      SVG_BBOX_BROWSER_PATH: '/env/browser',
      PUPPETEER_EXECUTABLE_PATH: '/env/p'
    });
  });

  it('throws when a value flag has no value', () => {
    expect(() => backend.consumeBackendFlags(['--cdp-url'], {})).toThrow(/--cdp-url/);
    expect(() => backend.consumeBackendFlags(['--backend', '--quiet'], {})).toThrow(/--backend/);
  });
});

describe('attach URL guard', () => {
  it('refuses a non-loopback --cdp-url without --cdp-allow-remote', () => {
    /** @type {string[]} */
    const warnings = [];
    expect(() =>
      backend.validateCdpUrl('http://192.0.2.1:9222', {
        allowRemote: false,
        warn: (m) => warnings.push(m)
      })
    ).toThrow(/non-loopback.*--cdp-allow-remote/);
    expect(warnings).toEqual([]);
  });

  it('accepts it with a warning when --cdp-allow-remote is given', () => {
    /** @type {string[]} */
    const warnings = [];
    backend.validateCdpUrl('http://192.0.2.1:9222', {
      allowRemote: true,
      warn: (m) => warnings.push(m)
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('192.0.2.1');
  });

  it('accepts loopback silently and refuses other protocols', () => {
    /** @type {string[]} */
    const warnings = [];
    const warn = (/** @type {string} */ m) => warnings.push(m);
    backend.validateCdpUrl('ws://localhost:9222/devtools/browser/x', { allowRemote: false, warn });
    backend.validateCdpUrl('http://[::1]:9222', { allowRemote: false, warn });
    expect(warnings).toEqual([]);
    expect(() => backend.validateCdpUrl('file:///etc/hosts', { allowRemote: false, warn })).toThrow(
      /protocol/
    );
  });
});

describe('auto backend', () => {
  const never = async () => {
    throw new Error('probe must not run');
  };

  it('uses puppeteer when a browser is installed, without probing', async () => {
    await expect(backend.resolveAuto({ hasBrowser: () => true, probe: never })).resolves.toBe(
      'puppeteer'
    );
  });

  it('uses cdp-attach when no browser is installed and port 9222 answers', async () => {
    await expect(
      backend.resolveAuto({ hasBrowser: () => false, probe: async () => true })
    ).resolves.toBe('cdp-attach');
  });

  it('stays on puppeteer when nothing answers', async () => {
    await expect(
      backend.resolveAuto({ hasBrowser: () => false, probe: async () => false })
    ).resolves.toBe('puppeteer');
  });
});

describe('undetectable backend against a mock API', () => {
  /** @type {http.Server} */
  let server;
  let apiUrl = '';
  /** @type {string[]} */
  let requests = [];
  /** @type {any} */
  let startReply;
  let closed = 0;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      requests.push(String(req.url));
      res.setHeader('content-type', 'application/json');
      if (req.url === '/status') res.end(JSON.stringify({ code: 0, status: 'success' }));
      else if (String(req.url).startsWith('/profile/start/')) res.end(JSON.stringify(startReply));
      else res.end(JSON.stringify({ code: 0, status: 'success' }));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(undefined)));
    apiUrl = `http://127.0.0.1:${/** @type {any} */ (server.address()).port}`;
  });

  afterAll(async () => {
    await new Promise((resolve) => server.close(() => resolve(undefined)));
  });

  beforeEach(() => {
    requests = [];
    closed = 0;
    startReply = {
      code: 0,
      status: 'success',
      data: { debug_port: '52967', websocket_link: 'ws://127.0.0.1:52967/devtools/browser/x' }
    };
  });

  afterEach(() => {
    requests = [];
  });

  const fakeAttach = async () => ({
    close: async () => {
      closed++;
    }
  });

  it('checks status, starts the profile and stops it on close', async () => {
    const browser = await backend.openUndetectable(
      { profileId: 'p1', apiUrl },
      { attach: fakeAttach }
    );
    expect(requests).toEqual(['/status', '/profile/start/p1']);
    await browser.close();
    await browser.close();
    expect(closed).toBe(1);
    expect(requests).toEqual(['/status', '/profile/start/p1', '/profile/stop/p1']);
  });

  it('leaves the profile running with keepOpen', async () => {
    const browser = await backend.openUndetectable(
      { profileId: 'p1', apiUrl, keepOpen: true },
      { attach: fakeAttach }
    );
    await browser.close();
    expect(requests).toEqual(['/status', '/profile/start/p1']);
  });

  it('does not stop a profile it failed to start', async () => {
    startReply = { code: 1, status: 'error', data: { error: 'Profile is started' } };
    await expect(
      backend.openUndetectable({ profileId: 'p1', apiUrl }, { attach: fakeAttach })
    ).rejects.toThrow(/Profile is started/);
    expect(requests).toEqual(['/status', '/profile/start/p1']);
  });

  it('treats an empty debug_port as a failed start', async () => {
    startReply = { code: 0, status: 'success', data: { debug_port: '', websocket_link: '' } };
    await expect(
      backend.openUndetectable({ profileId: 'p1', apiUrl }, { attach: fakeAttach })
    ).rejects.toThrow(/debug_port/);
    expect(requests).toEqual(['/status', '/profile/start/p1']);
  });

  it('stops the profile it started when the attach fails', async () => {
    const attach = async () => {
      throw new Error('attach failed (stub)');
    };
    await expect(backend.openUndetectable({ profileId: 'p1', apiUrl }, { attach })).rejects.toThrow(
      /attach failed/
    );
    expect(requests).toEqual(['/status', '/profile/start/p1', '/profile/stop/p1']);
  });

  it('reports an app that is not running', async () => {
    await expect(
      backend.openUndetectable(
        { profileId: 'p1', apiUrl: 'http://127.0.0.1:1' },
        { attach: fakeAttach }
      )
    ).rejects.toThrow(/Undetectable.*not reachable/);
  });

  it('rejects a profile id that could change the URL', async () => {
    await expect(
      backend.openUndetectable({ profileId: '../close', apiUrl }, { attach: fakeAttach })
    ).rejects.toThrow(/profile id/);
    expect(requests).toEqual([]);
  });
});
