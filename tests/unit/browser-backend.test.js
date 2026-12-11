/**
 * Backend selection, flag parsing, attach URL guard, auto mode and the
 * Undetectable flow (TRDD-UD8U4WOC). No browser is launched: the CDP attach is
 * injected and the Undetectable app is a mock HTTP server on loopback.
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from 'vitest';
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
        '--backend=cdp-attach',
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
    // WHY (TRDD-UD8U4WOC decision 1): the typed flags are recorded apart from env.
    expect(backend.typedFlags(env)).toEqual({ allowRemote: true, cdpUrl: true });
    expect(env).toEqual({
      SVG_BBOX_BACKEND: 'cdp-attach',
      SVG_BBOX_CDP_URL: 'http://127.0.0.1:9333',
      // --cdp-allow-remote sets no variable: only the typed flag allows a remote host.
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

describe('remote hosts need the typed --cdp-allow-remote (TRDD-UD8U4WOC decision 1)', () => {
  // WHY 0.0.0.0:1: not loopback by name, but a connect to it fails at once, so a
  // red run cannot hang on a blackholed address.
  const REMOTE = 'http://0.0.0.0:1';

  it('records the typed flag and forgets it on the next call', () => {
    const env = {};
    backend.consumeBackendFlags(['--cdp-allow-remote'], env);
    expect(backend.typedFlags(env).allowRemote).toBe(true);
    expect(env).toEqual({});
    backend.consumeBackendFlags(['a.svg'], env);
    expect(backend.typedFlags(env).allowRemote).toBe(false);
  });

  it('ignores SVG_BBOX_CDP_ALLOW_REMOTE from the environment', () => {
    const env = { SVG_BBOX_CDP_ALLOW_REMOTE: '1' };
    backend.consumeBackendFlags(['a.svg'], env);
    expect(backend.typedFlags(env).allowRemote).toBe(false);
  });

  // WHY: the host check must run before any network call.
  it.each(['cdp-attach', 'puppeteer-attach'])(
    '%s refuses a remote --cdp-url when only the env var allows it',
    async (id) => {
      const env = { SVG_BBOX_CDP_ALLOW_REMOTE: '1', SVG_BBOX_CDP_URL: REMOTE };
      await expect(backend.openBackend(id, { args: [], env })).rejects.toThrow(
        /non-loopback.*--cdp-allow-remote/
      );
    }
  );

  // The positive half: the typed flag must still reach the attach, so it fails on
  // the connect (nothing listens on port 1), not on the host check.
  it.each(['cdp-attach', 'puppeteer-attach'])(
    '%s lets a remote --cdp-url through with the typed --cdp-allow-remote',
    async (id) => {
      const env = {};
      backend.consumeBackendFlags(
        ['--backend', id, '--cdp-url', REMOTE, '--cdp-allow-remote'],
        env
      );
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const error = await backend.openBackend(id, { args: [], env }).catch((e) => e);
        expect(error).toBeInstanceOf(Error);
        expect(error.message).not.toMatch(/non-loopback/);
        expect(warn).toHaveBeenCalledWith(expect.stringContaining('0.0.0.0'));
      } finally {
        warn.mockRestore();
      }
    }
  );

  it('undetectable refuses a remote API address when only the env var allows it', async () => {
    const env = {
      SVG_BBOX_CDP_ALLOW_REMOTE: '1',
      SVG_BBOX_UNDETECTABLE_PROFILE: 'p1',
      SVG_BBOX_UNDETECTABLE_URL: REMOTE
    };
    await expect(backend.openBackend('undetectable', { args: [], env })).rejects.toThrow(
      /non-loopback.*--cdp-allow-remote/
    );
  });
});

describe('typed --cdp-url needs an attach backend (TRDD-UD8U4WOC decision 2)', () => {
  const URL_ARGS = ['a.svg', '--cdp-url', 'http://127.0.0.1:9222'];

  it.each([
    [[]],
    [['--backend', 'puppeteer']],
    [['--backend', 'cdp']],
    [['--backend', 'launcher']],
    [['--backend', 'undetectable']],
    [['--backend', 'auto']]
  ])('is an error with a launching backend: %j', (extra) => {
    expect(() => backend.consumeBackendFlags([...URL_ARGS, ...extra], {})).toThrow(
      /--cdp-url.*puppeteer-attach.*cdp-attach/s
    );
  });

  it('is an error when SVG_BBOX_BACKEND names a launching backend, auto included', () => {
    for (const id of ['cdp', 'auto']) {
      expect(() => backend.consumeBackendFlags(URL_ARGS, { SVG_BBOX_BACKEND: id })).toThrow(
        /--cdp-url/
      );
    }
  });

  it('is accepted with an attach backend from the flag or the env', () => {
    expect(backend.consumeBackendFlags([...URL_ARGS, '--backend', 'cdp-attach'], {})).toEqual([
      'a.svg'
    ]);
    expect(backend.consumeBackendFlags(URL_ARGS, { SVG_BBOX_BACKEND: 'puppeteer-attach' })).toEqual(
      ['a.svg']
    );
  });

  it('leaves SVG_BBOX_CDP_URL from the environment alone with a launching backend', () => {
    const env = { SVG_BBOX_CDP_URL: 'http://127.0.0.1:9222', SVG_BBOX_BACKEND: 'auto' };
    expect(backend.consumeBackendFlags(['a.svg', '--backend', 'cdp'], env)).toEqual(['a.svg']);
    expect(backend.typedFlags(env).cdpUrl).toBe(false);
  });
});

describe('launchOrConnect with SBB_BROWSER_WS (TRDD-UD8U4WOC)', () => {
  const { launchOrConnect } = require('../../lib/puppeteer-utils.cjs');

  afterEach(() => {
    backend.consumeBackendFlags([], process.env);
    vi.unstubAllEnvs();
  });

  it('refuses a non-loopback SBB_BROWSER_WS when only the env var allows it', async () => {
    vi.stubEnv('SVG_BBOX_BACKEND', '');
    vi.stubEnv('SBB_BROWSER_WS', 'ws://0.0.0.0:1/devtools/browser/x');
    vi.stubEnv('SVG_BBOX_CDP_ALLOW_REMOTE', '1');
    await expect(launchOrConnect()).rejects.toThrow(/non-loopback.*--cdp-allow-remote/);
  });

  it('attaches to a typed --cdp-url instead of SBB_BROWSER_WS', async () => {
    vi.stubEnv('SVG_BBOX_BACKEND', '');
    vi.stubEnv('SBB_BROWSER_WS', 'ws://127.0.0.1:1/devtools/browser/x');
    backend.consumeBackendFlags(['--cdp-url', 'http://0.0.0.0:1'], process.env);
    await expect(launchOrConnect()).rejects.toThrow(/non-loopback.*--cdp-allow-remote/);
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
