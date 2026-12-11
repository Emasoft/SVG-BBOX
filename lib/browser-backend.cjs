/**
 * @file Browser backend selection (TRDD-UD8U4WOC): the one place that reads the
 * browser flags, picks a backend and opens every backend other than the default
 * Puppeteer launch (which stays in lib/puppeteer-utils.cjs).
 *
 * Selection, highest first: --backend, SVG_BBOX_BACKEND, SBB_BROWSER_WS (test
 * harness, forces puppeteer-attach), puppeteer.
 *
 * Ownership: a browser this module attached to is never sent Browser.close; its
 * close() removes only the context made here and disconnects.
 *
 * The Undetectable local API calls follow the client pattern of
 * undetectable-io/Undetectable-browser-MCP (MIT License, full notice: THIRD_PARTY_NOTICES.md).
 */

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { URL } = require('url');
const { setTimeout: delay } = require('timers/promises');
const { ensureBrowserSync, findBrowser } = require('./ensure-browser.cjs');
const { launchDirect, attachDirect, resolveWsEndpoint, _internal } = require('./cdp-direct.cjs');
const { BROWSER_TIMEOUT_MS, PROTOCOL_TIMEOUT_MS } = require('../config/timeouts.cjs');

const BACKEND_IDS = Object.freeze([
  'puppeteer',
  'puppeteer-attach',
  'cdp',
  'cdp-attach',
  'undetectable',
  'launcher',
  'auto'
]);
const AUTO_CDP_URL = 'http://127.0.0.1:9222';
const UNDETECTABLE_DEFAULT_URL = 'http://127.0.0.1:25325';
const KILL_GRACE_MS = 5000;

/** @type {Record<string, string>} flag -> environment variable it sets */
const VALUE_FLAGS = {
  '--backend': 'SVG_BBOX_BACKEND',
  '--cdp-url': 'SVG_BBOX_CDP_URL',
  '--undetectable-profile': 'SVG_BBOX_UNDETECTABLE_PROFILE',
  '--browser': 'SVG_BBOX_BROWSER',
  '--browser-path': 'SVG_BBOX_BROWSER_PATH'
};
/** @type {Record<string, string>} */
const BOOLEAN_FLAGS = {
  '--undetectable-keep-open': 'SVG_BBOX_UNDETECTABLE_KEEP_OPEN'
};
// Backends that start their own browser: a typed --cdp-url has nothing to attach to.
const LAUNCHING_BACKENDS = new Set(['puppeteer', 'cdp', 'launcher', 'undetectable', 'auto']);

/** @typedef {Record<string, string | undefined>} Env */
/** @typedef {{owned: boolean, backend: string, shutdown: () => Promise<unknown>}} Ownership */

/** @type {WeakMap<object, Ownership>} */
const ownership = new WeakMap();
/** @type {WeakMap<Env, Array<[string, string | undefined]>>} values replaced by flags */
const replaced = new WeakMap();
/**
 * Flags typed on the command line that must not come from the environment.
 * WHY (TRDD-UD8U4WOC decisions 1 and 2): --cdp-allow-remote hands a remote host
 * full control of a browser, so a variable left in a shell profile must not grant
 * it; and only a typed --cdp-url is an error with a launching backend.
 * @type {WeakMap<Env, {allowRemote: boolean, cdpUrl: boolean}>}
 */
const typed = new WeakMap();

/** @param {string} id */
function assertBackendId(id) {
  if (!BACKEND_IDS.includes(id)) {
    throw new Error(`Unknown backend "${id}". Valid ids: ${BACKEND_IDS.join(', ')}.`);
  }
}

/**
 * Removes the browser flags from argv and turns them into environment variables,
 * so a flag beats the same variable and child CLIs inherit the choice. Every call
 * first undoes the previous one, because tests run several CLIs in one process.
 * Two flags are exceptions (TRDD-UD8U4WOC): --cdp-allow-remote sets no variable
 * and is only recorded (see typedFlags), and a typed --cdp-url with a backend that
 * launches its own browser is an error instead of being silently ignored.
 * @param {string[]} args argv without the node and script entries
 * @param {Env} [env]
 * @returns {string[]} the other arguments
 */
function consumeBackendFlags(args, env = process.env) {
  for (const [name, value] of replaced.get(env) ?? []) {
    if (value === undefined) {
      delete env[name];
    } else {
      env[name] = value;
    }
  }
  replaced.delete(env);
  // Reset first, so a throw below or a later call never sees an earlier CLI's flags.
  typed.delete(env);

  /** @type {string[]} */
  const rest = [];
  /** @type {Record<string, string>} */
  const set = {};
  let allowRemote = false;
  for (let i = 0; i < args.length; i++) {
    const arg = String(args[i]);
    const equals = arg.indexOf('=');
    const key = equals === -1 ? arg : arg.slice(0, equals);
    const valueName = Object.hasOwn(VALUE_FLAGS, key) ? VALUE_FLAGS[key] : undefined;
    const booleanName = Object.hasOwn(BOOLEAN_FLAGS, arg) ? BOOLEAN_FLAGS[arg] : undefined;
    if (valueName) {
      let value = equals === -1 ? undefined : arg.slice(equals + 1);
      const next = args[i + 1];
      if (equals === -1 && next !== undefined && !next.startsWith('-')) {
        value = next;
        i++;
      }
      if (!value) {
        throw new Error(`Missing value for flag: ${key}`);
      }
      set[valueName] = value;
    } else if (arg === '--cdp-allow-remote') {
      allowRemote = true;
    } else if (booleanName) {
      set[booleanName] = '1';
    } else {
      rest.push(arg);
    }
  }
  if (set.SVG_BBOX_BACKEND !== undefined) {
    assertBackendId(set.SVG_BBOX_BACKEND);
  }
  // --browser must beat the path variables, which outrank SVG_BBOX_BROWSER.
  const cleared =
    set.SVG_BBOX_BROWSER && !set.SVG_BBOX_BROWSER_PATH
      ? ['SVG_BBOX_BROWSER_PATH', 'PUPPETEER_EXECUTABLE_PATH']
      : [];
  const cdpUrl = set.SVG_BBOX_CDP_URL !== undefined;
  if (cdpUrl) {
    // Judged on the backend the run will use (flag, then env), before env changes.
    const merged = { ...env, ...set };
    for (const name of cleared) {
      delete merged[name];
    }
    const { backend } = resolveBackend(merged);
    if (LAUNCHING_BACKENDS.has(backend)) {
      throw new Error(
        `--cdp-url needs an attach backend (--backend puppeteer-attach or --backend cdp-attach); ` +
          `backend "${backend}" starts its own browser and would ignore it.`
      );
    }
  }
  const touched = [...Object.keys(set), ...cleared];
  if (touched.length > 0) {
    replaced.set(
      env,
      touched.map((name) => [name, env[name]])
    );
    for (const name of cleared) {
      delete env[name];
    }
    Object.assign(env, set);
  }
  if (allowRemote || cdpUrl) {
    typed.set(env, { allowRemote, cdpUrl });
  }
  return rest;
}

/**
 * The flags of the last consumeBackendFlags call on env that only count when typed.
 * @param {Env} [env]
 * @returns {{allowRemote: boolean, cdpUrl: boolean}}
 */
function typedFlags(env = process.env) {
  return typed.get(env) ?? { allowRemote: false, cdpUrl: false };
}

/**
 * @param {Env} [env]
 * @returns {{backend: string, source: 'explicit' | 'legacy' | 'default'}}
 */
function resolveBackend(env = process.env) {
  const explicit = (env.SVG_BBOX_BACKEND || '').trim();
  if (explicit) {
    assertBackendId(explicit);
    return { backend: explicit, source: 'explicit' };
  }
  if (env.SBB_BROWSER_WS) {
    return { backend: 'puppeteer-attach', source: 'legacy' };
  }
  return { backend: 'puppeteer', source: 'default' };
}

/**
 * A DevTools endpoint gives full control of a browser, so a host other than this
 * machine needs --cdp-allow-remote.
 * @param {string} url
 * @param {{allowRemote?: boolean, warn?: (message: string) => void}} [options]
 * @returns {URL}
 */
function validateCdpUrl(url, { allowRemote = false, warn = console.warn } = {}) {
  const parsed = new URL(url);
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(parsed.protocol)) {
    throw new Error(`Unsupported protocol in browser URL: ${parsed.protocol}`);
  }
  if (!_internal.isLoopbackHost(parsed.hostname)) {
    if (!allowRemote) {
      throw new Error(
        `Refusing non-loopback host "${parsed.hostname}". Pass --cdp-allow-remote to allow it.`
      );
    }
    warn(
      `Warning: connecting to remote host "${parsed.hostname}" (--cdp-allow-remote). ` +
        'Whoever can reach that DevTools port controls the browser.'
    );
  }
  return parsed;
}

/**
 * "auto": the default backend, or cdp-attach when no browser is installed but a
 * debuggable one answers on 127.0.0.1:9222.
 * @param {{hasBrowser?: () => boolean, probe?: () => Promise<boolean>}} [deps]
 * @returns {Promise<'puppeteer' | 'cdp-attach'>}
 */
async function resolveAuto({
  hasBrowser = () => findBrowser() !== null,
  probe = async () => {
    try {
      const response = await globalThis.fetch(`${AUTO_CDP_URL}/json/version`, {
        signal: globalThis.AbortSignal.timeout(1000)
      });
      return response.ok;
    } catch {
      return false;
    }
  }
} = {}) {
  if (hasBrowser()) {
    return 'puppeteer';
  }
  return (await probe()) ? 'cdp-attach' : 'puppeteer';
}

/**
 * Starts an Undetectable profile through its local API and attaches to it. The
 * profile is stopped on close only when this call started it and keepOpen is off.
 * @param {{profileId?: string, apiUrl?: string, keepOpen?: boolean, allowRemote?: boolean}} options
 * @param {{attach?: (options: {url: string, allowRemote?: boolean}) => Promise<any>}} [deps]
 * @returns {Promise<any>}
 */
async function openUndetectable(options, { attach = attachDirect } = {}) {
  const { profileId = '', keepOpen = false, allowRemote = false } = options;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(profileId)) {
    throw new Error(
      'Missing or invalid Undetectable profile id (--undetectable-profile <id>: letters, digits, "-", "_")'
    );
  }
  const base = validateCdpUrl(options.apiUrl || UNDETECTABLE_DEFAULT_URL, { allowRemote });
  /** @param {string} route @returns {Promise<any>} */
  const get = async (route) => {
    let response;
    try {
      response = await globalThis.fetch(new URL(route, base), {
        signal: globalThis.AbortSignal.timeout(BROWSER_TIMEOUT_MS)
      });
    } catch (error) {
      throw new Error(
        `Undetectable local API not reachable at ${base.origin} (is the app running?): ${/** @type {Error} */ (error).message}`
      );
    }
    if (!response.ok) {
      throw new Error(`Undetectable local API: HTTP ${response.status} for ${route}`);
    }
    return response.json();
  };

  const status = await get('/status');
  if (status?.code !== 0) {
    throw new Error(`Undetectable local API is not ready: ${JSON.stringify(status)}`);
  }
  const started = await get(`/profile/start/${profileId}`);
  const data = started?.data ?? {};
  if (started?.code !== 0 || !data.debug_port) {
    throw new Error(
      `Undetectable could not start profile "${profileId}": ${data.error ?? 'no debug_port in the reply'}`
    );
  }
  const stop = async () => {
    if (!keepOpen) {
      await get(`/profile/stop/${profileId}`).catch((error) => {
        console.warn(`Warning: could not stop profile "${profileId}": ${error.message}`);
      });
    }
  };

  let browser;
  try {
    browser = await attach({
      url: data.websocket_link || `http://127.0.0.1:${data.debug_port}`,
      allowRemote
    });
  } catch (error) {
    await stop();
    throw error;
  }
  const detach = browser.close.bind(browser);
  /** @type {Promise<void> | undefined} */
  let closing;
  browser.close = () => {
    closing ??= (async () => {
      try {
        await detach();
      } finally {
        await stop();
      }
    })();
    return closing;
  };
  return browser;
}

/**
 * puppeteer.connect() to a running browser, working in a context of its own so
 * the tabs that are already open are never touched.
 * @param {string} url
 * @param {boolean} allowRemote
 * @param {number} protocolTimeout
 * @returns {Promise<any>}
 */
async function openPuppeteerAttach(url, allowRemote, protocolTimeout) {
  const browserWSEndpoint = await resolveWsEndpoint(url, allowRemote, protocolTimeout);
  /** @type {any} */
  const browser = await require('puppeteer').connect({ browserWSEndpoint, protocolTimeout });
  /** @type {any} */
  let context;
  try {
    context = await browser.createBrowserContext();
  } catch (error) {
    await browser.disconnect();
    throw error;
  }
  /** @type {Promise<void> | undefined} */
  let closing;
  browser.newPage = () => context.newPage();
  browser.pages = () => context.pages();
  // Replaces Browser.close: no caller can shut down a browser we do not own.
  browser.close = () => {
    closing ??= (async () => {
      await context.close().catch(() => {});
      await browser.disconnect();
    })();
    return closing;
  };
  return browser;
}

/**
 * chrome-launcher starts the browser, Puppeteer drives it.
 * WHY the Launcher class and not launch(): launch() installs a SIGINT handler
 * that calls process.exit(130), and gives no handle to kill when startup fails.
 * @param {string} executablePath
 * @param {string[]} args
 * @param {number} protocolTimeout
 * @returns {Promise<any>}
 */
async function openLauncher(executablePath, args, protocolTimeout) {
  const { Launcher } = await import('chrome-launcher');
  // Our own fresh profile (never the user's); chrome-launcher does not remove it.
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbb-launcher-'));
  /** @type {any} */
  const launcher = new Launcher({
    chromePath: executablePath,
    userDataDir,
    chromeFlags: ['--headless=new', ...args]
  });
  const kill = () => {
    try {
      launcher.kill();
    } catch {
      // never started or already gone
    }
  };
  const removeProfile = () => {
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch {
      // best effort
    }
  };
  const onExit = () => {
    kill();
    removeProfile();
  };
  /** @type {Array<[NodeJS.Signals, () => void]>} */
  const signalHooks = /** @type {NodeJS.Signals[]} */ (['SIGINT', 'SIGTERM', 'SIGHUP']).map(
    (signal) => [
      signal,
      () => {
        removeHooks();
        onExit();
        if (process.listenerCount(signal) === 0) {
          process.kill(process.pid, signal);
        }
      }
    ]
  );
  const removeHooks = () => {
    process.removeListener('exit', onExit);
    for (const [signal, handler] of signalHooks) {
      process.removeListener(signal, handler);
    }
  };
  process.on('exit', onExit);
  for (const [signal, handler] of signalHooks) {
    process.on(signal, handler);
  }
  const cleanup = async () => {
    removeHooks();
    const child = launcher.chromeProcess;
    const exited =
      child && child.exitCode === null && child.signalCode === null
        ? new Promise((resolve) => child.once('exit', resolve))
        : null;
    kill();
    if (exited) {
      await Promise.race([exited, delay(KILL_GRACE_MS, undefined, { ref: false })]);
    }
    removeProfile();
  };

  try {
    await launcher.launch();
    /** @type {any} */
    const browser = await require('puppeteer').connect({
      browserURL: `http://127.0.0.1:${launcher.port}`,
      protocolTimeout
    });
    /** @type {Promise<void> | undefined} */
    let closing;
    browser.close = () => {
      closing ??= (async () => {
        await browser.disconnect().catch(() => {});
        await cleanup();
      })();
      return closing;
    };
    return browser;
  } catch (error) {
    await cleanup();
    throw error;
  }
}

/** @returns {string} the executable a launching backend must start */
function requireBrowserPath() {
  ensureBrowserSync();
  const found = findBrowser();
  if (!found) {
    throw new Error(
      'No Chromium-family browser found. Install one or pass --browser-path <executable>.'
    );
  }
  return found.path;
}

/**
 * Opens a backend other than "puppeteer" and "auto" and records its ownership.
 * @param {string} backend
 * @param {{args: string[], timeout?: number, protocolTimeout?: number, url?: string, env?: Env}} options
 * @returns {Promise<any>}
 */
async function openBackend(backend, options) {
  const { args, env = process.env } = options;
  const timeout = options.timeout || BROWSER_TIMEOUT_MS;
  const protocolTimeout = options.protocolTimeout || PROTOCOL_TIMEOUT_MS;
  // WHY typedFlags and not SVG_BBOX_CDP_ALLOW_REMOTE: only the typed flag may
  // allow a remote host (TRDD-UD8U4WOC decision 1); the variable is ignored.
  const allowRemote = typedFlags(env).allowRemote;
  let browser;
  if (backend === 'cdp') {
    browser = await launchDirect({ executablePath: requireBrowserPath(), args, timeout });
  } else if (backend === 'launcher') {
    browser = await openLauncher(requireBrowserPath(), args, protocolTimeout);
  } else if (backend === 'undetectable') {
    browser = await openUndetectable({
      profileId: env.SVG_BBOX_UNDETECTABLE_PROFILE,
      apiUrl: env.SVG_BBOX_UNDETECTABLE_URL,
      keepOpen: env.SVG_BBOX_UNDETECTABLE_KEEP_OPEN === '1',
      allowRemote
    });
  } else {
    const url = options.url || env.SVG_BBOX_CDP_URL;
    if (!url) {
      throw new Error(
        `--backend ${backend} needs --cdp-url (or SVG_BBOX_CDP_URL), for example ${AUTO_CDP_URL}. ` +
          'The browser must be started with --remote-debugging-port (Chrome 136+ also needs a non-default --user-data-dir).'
      );
    }
    validateCdpUrl(url, { allowRemote });
    browser =
      backend === 'cdp-attach'
        ? await attachDirect({ url, allowRemote })
        : await openPuppeteerAttach(url, allowRemote, protocolTimeout);
  }
  trackBrowser(browser, {
    owned: backend === 'cdp' || backend === 'launcher',
    backend,
    shutdown: () => browser.close()
  });
  return browser;
}

/** @param {object} browser @param {Ownership} record */
function trackBrowser(browser, record) {
  ownership.set(browser, record);
}

/** @param {object} browser @returns {Ownership | undefined} */
function getOwnership(browser) {
  return ownership.get(browser);
}

module.exports = {
  BACKEND_IDS,
  AUTO_CDP_URL,
  consumeBackendFlags,
  typedFlags,
  resolveBackend,
  resolveAuto,
  validateCdpUrl,
  openUndetectable,
  openBackend,
  trackBrowser,
  getOwnership
};
