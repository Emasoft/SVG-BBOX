/**
 * @file Direct Chrome DevTools Protocol (CDP) client with a small Puppeteer-shaped
 * browser/page adapter, so the CLIs can drive any installed Chromium-family browser
 * without Puppeteer.
 *
 * Credits: the endpoint discovery (/json/version -> webSocketDebuggerUrl), the
 * id-matched send/reply loop with per-call timeouts and the flat-session target
 * attach flow are adapted from undetectable-io/chromium-cdp-mcp (src/server.ts:
 * discoverWs, openCdp), MIT License, Copyright (c) 2026 chromium-cdp-mcp contributors,
 * https://github.com/undetectable-io/chromium-cdp-mcp (full notice: THIRD_PARTY_NOTICES.md)
 * The local API client of undetectable-io/Undetectable-browser-MCP was not needed:
 * this module only launches or attaches to a plain CDP endpoint.
 *
 * Behaviour matched to puppeteer-core 24 (re-implemented, not copied):
 * - evaluate: Runtime.callFunctionOn with returnByValue + awaitPromise + userGesture
 *   (cdp/ExecutionContext.js), errors built like createEvaluationError (cdp/utils.js);
 * - setContent: document.open/write/close, then wait for the lifecycle event that
 *   follows the "init" the write causes (cdp/Frame.js setContent);
 * - screenshot: clip gets scale 1 and captureBeyondViewport true, omitBackground uses
 *   Emulation.setDefaultBackgroundColorOverride alpha 0 and resets it (api/Page.js,
 *   cdp/Page.js _screenshot);
 * - default viewport 800x600.
 *
 * WHY no runtime dependency: Node >= 24 ships global fetch and WebSocket, and a
 * direct CDP client lets svg-bbox use the browser the user already has.
 *
 * Surface (anything else throws "not supported"):
 *   browser: newPage, pages, close, disconnect, process, wsEndpoint
 *   page: evaluate, setContent, addScriptTag({path}), setViewport, screenshot,
 *         setDefaultTimeout, setDefaultNavigationTimeout, on(console|pageerror),
 *         url, isClosed, close
 *
 * Timeouts: every CDP call times out after SVG_BBOX_CDP_TIMEOUT milliseconds
 * (default PROTOCOL_TIMEOUT_MS from config/timeouts.cjs, the same budget the
 * Puppeteer launch uses as protocolTimeout).
 */

'use strict';

const { execFileSync, spawn } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { URL } = require('url');
const vm = require('vm');
const { PROTOCOL_TIMEOUT_MS } = require('../config/timeouts.cjs');

/** Puppeteer default page timeout (ms). */
const DEFAULT_PAGE_TIMEOUT_MS = 30000;
/** Puppeteer default launch timeout (ms). */
const DEFAULT_LAUNCH_TIMEOUT_MS = 30000;
/** Grace period for Browser.close before SIGKILL (ms). */
const CLOSE_GRACE_MS = 5000;
const DEFAULT_VIEWPORT = Object.freeze({ width: 800, height: 600 });

// In-page code is kept as strings: it runs in the browser, and this .cjs file is
// linted and type-checked as Node code.
const SET_CONTENT_FN =
  // ubs:ignore -- document.write replaces the whole document of our own headless page; Puppeteer's setContent does the same
  'function (html) { document.open(); document.write(html); document.close(); }';
const ADD_SCRIPT_FN =
  'function (content) { const script = document.createElement("script"); script.type = "text/javascript"; script.text = content; (document.head || document.documentElement).appendChild(script); }';

/**
 * Per-call CDP timeout in milliseconds, read at call time so tests and callers can
 * change it with the environment.
 * @returns {number}
 */
function cdpTimeoutMs() {
  const raw = process.env.SVG_BBOX_CDP_TIMEOUT;
  if (raw === undefined || raw.trim() === '') {
    return PROTOCOL_TIMEOUT_MS;
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(
      `SVG_BBOX_CDP_TIMEOUT must be a positive number of milliseconds, got ${JSON.stringify(raw)}`
    );
  }
  return value;
}

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Waits for the promise, but no longer than ms.
 * WHY not Promise.race with delay(ms): the losing delay timer stays armed and keeps
 * node running until it fires, which added about 5 s to every run (TRDD-35TMIRXG).
 * @param {Promise<unknown>} promise
 * @param {number} ms
 * @returns {Promise<void>}
 */
async function settleWithin(promise, ms) {
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  try {
    await Promise.race([
      promise,
      new Promise((resolve) => {
        timer = setTimeout(resolve, ms);
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * True for hosts that can only reach this machine: localhost, 127.0.0.0/8, ::1.
 * WHY: a DevTools endpoint gives full control of the browser, so attaching to a
 * remote one must be an explicit choice (allowRemote).
 * @param {string} hostname
 * @returns {boolean}
 */
function isLoopbackHost(hostname) {
  const host = String(hostname)
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  if (host === 'localhost') {
    return true;
  }
  if (net.isIPv4(host)) {
    return host.startsWith('127.');
  }
  if (net.isIPv6(host)) {
    return host === '::1' || host === '0:0:0:0:0:0:0:1';
  }
  return false;
}

/**
 * @param {string} hostname
 * @param {boolean} allowRemote
 * @param {string} what
 */
function assertHostAllowed(hostname, allowRemote, what) {
  if (!allowRemote && !isLoopbackHost(hostname)) {
    throw new Error(
      `cdp-direct: refusing ${what} on non-loopback host "${hostname}" (pass allowRemote: true to allow it)`
    );
  }
}

/**
 * Value of a by-value RemoteObject, like Puppeteer valueFromRemoteObject.
 * @param {any} remoteObject
 * @returns {any}
 */
function valueFromRemoteObject(remoteObject) {
  if (remoteObject && remoteObject.unserializableValue) {
    const raw = String(remoteObject.unserializableValue);
    if (remoteObject.type === 'bigint') {
      return BigInt(raw.replace('n', ''));
    }
    switch (raw) {
      case '-0':
        return -0;
      case 'NaN':
        return NaN;
      case 'Infinity':
        return Infinity;
      case '-Infinity':
        return -Infinity;
      default:
        throw new Error('Unsupported unserializable value: ' + raw);
    }
  }
  return remoteObject ? remoteObject.value : undefined;
}

/**
 * Error for a Runtime exceptionDetails, like Puppeteer createEvaluationError: a
 * thrown primitive is returned as that value, a thrown Error keeps its name and
 * message, and the page stack frames are appended to the stack.
 * @param {any} details
 * @returns {any}
 */
function createEvaluationError(details) {
  const exception = details && details.exception;
  let name = 'Error';
  let message = '';
  if (!exception) {
    message = String((details && details.text) || 'Evaluation failed');
  } else if (
    (exception.type !== 'object' || exception.subtype !== 'error') &&
    !exception.objectId
  ) {
    return valueFromRemoteObject(exception);
  } else {
    const frames =
      details.stackTrace && Array.isArray(details.stackTrace.callFrames)
        ? details.stackTrace.callFrames
        : [];
    const lines = String(exception.description || details.text || '').split('\n    at ');
    const size = Math.min(frames.length, lines.length - 1);
    if (size > 0) {
      lines.splice(-size, size);
    }
    if (exception.className) {
      name = String(exception.className);
    }
    message = lines.join('\n');
    if (message.startsWith(`${name}: `)) {
      message = message.slice(name.length + 2);
    }
  }
  const error = new Error(message);
  error.name = name;
  const frames =
    details && details.stackTrace && Array.isArray(details.stackTrace.callFrames)
      ? details.stackTrace.callFrames
      : [];
  if (frames.length > 0) {
    const head = `${name}: ${message}`;
    const remote = frames.map(
      (/** @type {any} */ f) =>
        `    at ${f.functionName || '<anonymous>'} (${f.url}:${Number(f.lineNumber) + 1}:${Number(f.columnNumber) + 1})`
    );
    error.stack = [head, ...remote].join('\n');
  }
  return error;
}

/**
 * @param {string} text
 * @returns {boolean}
 */
function compilesAsExpression(text) {
  try {
    // Compiles only, never runs: a syntax check of the function text.
    new vm.Script(`(${text})`);
    return true;
  } catch {
    return false;
  }
}

/**
 * Source of a function as an expression, like Puppeteer stringifyFunction: method
 * shorthand ("foo() {}") is turned into a function expression.
 * @param {Function} fn
 * @returns {string}
 */
function stringifyFunction(fn) {
  let text = fn.toString();
  if (compilesAsExpression(text)) {
    return text;
  }
  text = text.startsWith('async ')
    ? 'async function ' + text.slice('async '.length)
    : 'function ' + text;
  if (compilesAsExpression(text)) {
    return text;
  }
  throw new Error('Passed function cannot be serialized!');
}

/**
 * CallArgument for one evaluate argument, like Puppeteer convertArgument (JSON
 * values; bigint and the special numbers go as unserializableValue).
 * @param {unknown} arg
 * @returns {{value?: unknown, unserializableValue?: string}}
 */
function convertArgument(arg) {
  if (typeof arg === 'bigint') {
    return { unserializableValue: `${arg.toString()}n` };
  }
  if (Object.is(arg, -0)) {
    return { unserializableValue: '-0' };
  }
  if (Object.is(arg, Infinity)) {
    return { unserializableValue: 'Infinity' };
  }
  if (Object.is(arg, -Infinity)) {
    return { unserializableValue: '-Infinity' };
  }
  if (Object.is(arg, NaN)) {
    return { unserializableValue: 'NaN' };
  }
  return { value: arg };
}

// Property names that generic code (await, JSON, test matchers, pretty printers)
// probes on any object; they must read as undefined, not throw.
const PASSTHROUGH_PROPS = new Set([
  'then',
  'toJSON',
  'asymmetricMatch',
  '$$typeof',
  'nodeType',
  'constructor'
]);

/**
 * Wraps an adapter so that any Puppeteer member outside the supported surface
 * throws a clear error instead of silently returning undefined.
 * @template {object} T
 * @param {T} target
 * @param {string} label
 * @returns {T}
 */
function strictSurface(target, label) {
  return new Proxy(target, {
    get(obj, prop, receiver) {
      if (
        typeof prop === 'symbol' ||
        prop in obj ||
        PASSTHROUGH_PROPS.has(prop) ||
        prop.startsWith('@@')
      ) {
        return Reflect.get(obj, prop, receiver);
      }
      throw new Error(`cdp-direct: ${label}.${prop} is not supported by the direct CDP adapter`);
    }
  });
}

/**
 * @typedef {object} PendingCall
 * @property {(value: any) => void} resolve
 * @property {(error: Error) => void} reject
 * @property {ReturnType<typeof setTimeout>} timer
 * @property {string} method
 * @property {string | undefined} sessionId
 */

/**
 * One CDP WebSocket connection: id-matched calls with timeouts, event fan-out
 * ("event" with {method, params, sessionId}) and rejection of pending calls when a
 * session ends (target crash, detach, destroy) or the socket closes.
 */
class CdpConnection extends EventEmitter {
  /**
   * Opens a WebSocket to a CDP endpoint.
   * @param {string} url
   * @param {number} [timeoutMs]
   * @returns {Promise<CdpConnection>}
   */
  static async connect(url, timeoutMs) {
    const WS = globalThis.WebSocket;
    if (typeof WS !== 'function') {
      throw new Error('cdp-direct needs the global WebSocket (Node >= 22)');
    }
    const limit = timeoutMs ?? cdpTimeoutMs();
    const ws = new WS(url);
    await new Promise((resolve, reject) => {
      let settled = false;
      /** @param {Error | null} error */
      const finish = (error) => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        ws.removeEventListener('open', onOpen);
        ws.removeEventListener('error', onError);
        ws.removeEventListener('close', onError);
        if (error) {
          try {
            ws.close();
          } catch {
            // already closed
          }
          reject(error);
        } else {
          resolve(undefined);
        }
      };
      const onOpen = () => finish(null);
      const onError = () => finish(new Error(`CDP connect to ${url} failed`));
      const timer = setTimeout(
        () => finish(new Error(`CDP connect to ${url} timed out after ${limit}ms`)),
        limit
      );
      ws.addEventListener('open', onOpen);
      ws.addEventListener('error', onError);
      ws.addEventListener('close', onError);
    });
    return new CdpConnection(ws, url);
  }

  /**
   * @param {WebSocket} ws
   * @param {string} url
   */
  constructor(ws, url) {
    super();
    this._ws = ws;
    this.url = url;
    this._nextId = 0;
    /** @type {Map<number, PendingCall>} */
    this._pending = new Map();
    /** @type {Map<string, string>} targetId -> sessionId */
    this._targetSessions = new Map();
    /** @type {Map<string, string>} sessionId -> reason it ended */
    this._deadSessions = new Map();
    this._closed = false;
    this._closeReason = '';
    ws.addEventListener('message', (ev) => this._onMessage(ev.data));
    ws.addEventListener('close', () => this._onClose('CDP socket closed'));
    // An error is always followed by close; the listener keeps it from being unhandled.
    ws.addEventListener('error', () => {});
  }

  /** @returns {boolean} */
  get closed() {
    return this._closed;
  }

  /**
   * Remembers which session belongs to a target, so target-level crash/destroy
   * events can reject that session.
   * @param {string} targetId
   * @param {string} sessionId
   */
  bindTarget(targetId, sessionId) {
    this._targetSessions.set(targetId, sessionId);
  }

  /**
   * Sends one CDP command and resolves with its result.
   * @param {string} method
   * @param {object} [params]
   * @param {string} [sessionId]
   * @param {number} [timeoutMs]
   * @returns {Promise<any>}
   */
  send(method, params = {}, sessionId, timeoutMs) {
    if (this._closed) {
      return Promise.reject(new Error(`CDP ${method} failed: ${this._closeReason}`));
    }
    if (sessionId !== undefined) {
      const dead = this._deadSessions.get(sessionId);
      if (dead !== undefined) {
        return Promise.reject(new Error(`CDP ${method} failed: ${dead}`));
      }
    }
    let limit;
    try {
      limit = timeoutMs ?? cdpTimeoutMs();
    } catch (error) {
      return Promise.reject(error);
    }
    const id = ++this._nextId;
    /** @type {Record<string, unknown>} */
    const payload = { id, method, params };
    if (sessionId !== undefined) {
      payload.sessionId = sessionId;
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this._pending.delete(id);
        reject(new Error(`CDP ${method} timed out after ${limit}ms`));
      }, limit);
      this._pending.set(id, { resolve, reject, timer, method, sessionId });
      try {
        this._ws.send(JSON.stringify(payload));
      } catch (error) {
        clearTimeout(timer);
        this._pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  /**
   * @param {unknown} data
   */
  _onMessage(data) {
    if (typeof data !== 'string') {
      return;
    }
    /** @type {any} */
    let msg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (msg === null || typeof msg !== 'object') {
      return;
    }
    if (typeof msg.id === 'number') {
      const pending = this._pending.get(msg.id);
      if (!pending) {
        return; // a reply that arrived after its timeout, or not ours
      }
      this._pending.delete(msg.id);
      clearTimeout(pending.timer);
      if (msg.error) {
        const detail = msg.error.data ? ` (${msg.error.data})` : '';
        pending.reject(new Error(`CDP ${pending.method} failed: ${msg.error.message}${detail}`));
      } else {
        pending.resolve(msg.result ?? {});
      }
      return;
    }
    if (typeof msg.method !== 'string') {
      return;
    }
    const params = msg.params || {};
    if (msg.method === 'Target.detachedFromTarget' && typeof params.sessionId === 'string') {
      this._endSession(params.sessionId, 'Target detached');
    } else if (msg.method === 'Inspector.targetCrashed' && typeof msg.sessionId === 'string') {
      this._endSession(msg.sessionId, 'Target crashed');
    } else if (msg.method === 'Inspector.detached' && typeof msg.sessionId === 'string') {
      this._endSession(msg.sessionId, 'Target detached');
    } else if (
      (msg.method === 'Target.targetCrashed' || msg.method === 'Target.targetDestroyed') &&
      typeof params.targetId === 'string'
    ) {
      const sessionId = this._targetSessions.get(params.targetId);
      if (sessionId !== undefined) {
        this._endSession(
          sessionId,
          msg.method === 'Target.targetCrashed' ? 'Target crashed' : 'Target closed'
        );
      }
    }
    this.emit('event', { method: msg.method, params, sessionId: msg.sessionId });
  }

  /**
   * Rejects every pending call of one session and marks the session dead.
   * @param {string} sessionId
   * @param {string} reason
   */
  _endSession(sessionId, reason) {
    if (this._deadSessions.has(sessionId)) {
      return;
    }
    this._deadSessions.set(sessionId, reason);
    for (const [id, pending] of this._pending) {
      if (pending.sessionId === sessionId) {
        this._pending.delete(id);
        clearTimeout(pending.timer);
        pending.reject(new Error(`CDP ${pending.method} failed: ${reason}`));
      }
    }
    this.emit('sessionended', sessionId, reason);
  }

  /**
   * @param {string} reason
   */
  _onClose(reason) {
    if (this._closed) {
      return;
    }
    this._closed = true;
    this._closeReason = reason;
    for (const pending of this._pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(`CDP ${pending.method} failed: ${reason}`));
    }
    this._pending.clear();
    this.emit('disconnected', reason);
  }

  /** Closes the socket and rejects every pending call now. */
  dispose() {
    try {
      this._ws.close();
    } catch {
      // already closed
    }
    this._onClose('CDP connection closed');
  }
}

/**
 * @typedef {object} ConsoleMessage
 * @property {() => string} type
 * @property {() => string} text
 */

/**
 * One page (target) in the browser context, attached through a flat session.
 */
class DirectPage {
  /**
   * @param {CdpConnection} conn
   * @param {string} targetId
   * @param {string} sessionId
   * @param {(page: DirectPage) => void} onClosed
   */
  constructor(conn, targetId, sessionId, onClosed) {
    this._conn = conn;
    this._targetId = targetId;
    this._sessionId = sessionId;
    this._onClosed = onClosed;
    this._emitter = new EventEmitter();
    this._mainFrameId = '';
    this._url = 'about:blank';
    /** @type {Map<string, number>} frameId -> default execution context id */
    this._contexts = new Map();
    /** @type {Set<() => void>} */
    this._contextWaiters = new Set();
    /** @type {Set<(name: string) => void>} */
    this._lifecycleListeners = new Set();
    /** @type {Set<(error: Error) => void>} */
    this._terminationListeners = new Set();
    this._closed = false;
    this._closeReason = '';
    this._defaultTimeout = DEFAULT_PAGE_TIMEOUT_MS;
    /** @type {number | undefined} */
    this._navigationTimeout = undefined;
    /** @param {{method: string, params: any, sessionId?: string}} msg */
    this._onEvent = (msg) => {
      if (msg.sessionId === this._sessionId) {
        this._handleEvent(msg.method, msg.params);
      }
    };
    /** @param {string} sessionId @param {string} reason */
    this._onSessionEnded = (sessionId, reason) => {
      if (sessionId === this._sessionId) {
        this._terminate(reason);
      }
    };
    /** @param {string} reason */
    this._onDisconnected = (reason) => this._terminate(reason);
    conn.on('event', this._onEvent);
    conn.on('sessionended', this._onSessionEnded);
    conn.on('disconnected', this._onDisconnected);
  }

  /**
   * Enables the domains the adapter needs and applies the default viewport.
   * @returns {Promise<void>}
   */
  async _init() {
    await this._send('Page.enable');
    const { frameTree } = await this._send('Page.getFrameTree');
    this._mainFrameId = frameTree.frame.id;
    this._url = String(frameTree.frame.url || 'about:blank');
    await this._send('Page.setLifecycleEventsEnabled', { enabled: true });
    await this._send('Runtime.enable');
    await this.setViewport({ ...DEFAULT_VIEWPORT });
  }

  /**
   * @param {string} method
   * @param {object} [params]
   * @returns {Promise<any>}
   */
  _send(method, params) {
    if (this._closed) {
      return Promise.reject(new Error(`CDP ${method} failed: ${this._closeReason}`));
    }
    return this._conn.send(method, params, this._sessionId);
  }

  /**
   * @param {string} method
   * @param {any} params
   */
  _handleEvent(method, params) {
    switch (method) {
      case 'Runtime.executionContextCreated': {
        const ctx = params.context || {};
        const aux = ctx.auxData || {};
        if (aux.isDefault && typeof aux.frameId === 'string') {
          this._contexts.set(aux.frameId, ctx.id);
          for (const wake of this._contextWaiters) {
            wake();
          }
        }
        break;
      }
      case 'Runtime.executionContextDestroyed':
        for (const [frameId, id] of this._contexts) {
          if (id === params.executionContextId) {
            this._contexts.delete(frameId);
          }
        }
        break;
      case 'Runtime.executionContextsCleared':
        this._contexts.clear();
        break;
      case 'Page.frameNavigated':
        if (params.frame && !params.frame.parentId) {
          this._mainFrameId = params.frame.id;
          this._url = String(params.frame.url || '') + String(params.frame.urlFragment || '');
        }
        break;
      case 'Page.lifecycleEvent':
        if (params.frameId === this._mainFrameId) {
          for (const listener of this._lifecycleListeners) {
            listener(String(params.name));
          }
        }
        break;
      case 'Runtime.consoleAPICalled':
        this._emitter.emit('console', consoleMessage(params));
        break;
      case 'Runtime.exceptionThrown':
        this._emitter.emit('pageerror', createEvaluationError(params.exceptionDetails));
        break;
      default:
        break;
    }
  }

  /**
   * @param {string} reason
   */
  _terminate(reason) {
    if (this._closed) {
      return;
    }
    this._closed = true;
    this._closeReason = reason;
    this._conn.off('event', this._onEvent);
    this._conn.off('sessionended', this._onSessionEnded);
    this._conn.off('disconnected', this._onDisconnected);
    const error = new Error(`Page closed: ${reason}`);
    for (const listener of this._terminationListeners) {
      listener(error);
    }
    this._terminationListeners.clear();
    this._contextWaiters.clear();
    this._lifecycleListeners.clear();
    this._onClosed(this);
  }

  /**
   * Default execution context of the main frame, waiting for it if the page is
   * between documents.
   * @returns {Promise<number>}
   */
  async _mainContextId() {
    const known = this._contexts.get(this._mainFrameId);
    if (known !== undefined) {
      return known;
    }
    const limit = cdpTimeoutMs();
    return await new Promise((resolve, reject) => {
      /** @param {Error} error */
      const onTerminated = (error) => {
        cleanup();
        reject(error);
      };
      const wake = () => {
        const id = this._contexts.get(this._mainFrameId);
        if (id !== undefined) {
          cleanup();
          resolve(id);
        }
      };
      const timer = setTimeout(() => {
        cleanup();
        reject(new Error(`No execution context for the main frame after ${limit}ms`));
      }, limit);
      const cleanup = () => {
        clearTimeout(timer);
        this._contextWaiters.delete(wake);
        this._terminationListeners.delete(onTerminated);
      };
      this._contextWaiters.add(wake);
      this._terminationListeners.add(onTerminated);
    });
  }

  /**
   * Runs a function declaration in the main frame and returns its JSON value.
   * @param {string} declaration
   * @param {unknown[]} args
   * @returns {Promise<any>}
   */
  async _callFunction(declaration, args) {
    const contextId = await this._mainContextId();
    const response = await this._send('Runtime.callFunctionOn', {
      functionDeclaration: declaration,
      executionContextId: contextId,
      arguments: args.map(convertArgument),
      returnByValue: true,
      awaitPromise: true,
      userGesture: true
    });
    if (response.exceptionDetails) {
      throw createEvaluationError(response.exceptionDetails);
    }
    return valueFromRemoteObject(response.result);
  }

  _assertOpen() {
    if (this._closed) {
      throw new Error(`Page is closed: ${this._closeReason}`);
    }
  }

  /**
   * Evaluates a function (with JSON arguments) or an expression string in the page.
   * @param {Function | string} pageFunction
   * @param {...unknown} args
   * @returns {Promise<any>}
   */
  async evaluate(pageFunction, ...args) {
    this._assertOpen();
    if (typeof pageFunction === 'string') {
      const contextId = await this._mainContextId();
      const response = await this._send('Runtime.evaluate', {
        expression: pageFunction,
        contextId,
        returnByValue: true,
        awaitPromise: true,
        userGesture: true
      });
      if (response.exceptionDetails) {
        throw createEvaluationError(response.exceptionDetails);
      }
      return valueFromRemoteObject(response.result);
    }
    if (typeof pageFunction !== 'function') {
      throw new TypeError('evaluate expects a function or an expression string');
    }
    return await this._callFunction(stringifyFunction(pageFunction), args);
  }

  /**
   * Replaces the document with html and waits for the load (or DOMContentLoaded)
   * that follows the "init" lifecycle event the write triggers.
   * @param {string} html
   * @param {{waitUntil?: string | string[], timeout?: number}} [options]
   * @returns {Promise<void>}
   */
  async setContent(html, options = {}) {
    this._assertOpen();
    const wanted = Array.isArray(options.waitUntil)
      ? options.waitUntil
      : [options.waitUntil ?? 'load'];
    /** @type {string[]} */
    const events = wanted.map((name) => {
      if (name === 'load') {
        return 'load';
      }
      if (name === 'domcontentloaded') {
        return 'DOMContentLoaded';
      }
      throw new Error(`setContent: waitUntil "${name}" is not supported by the direct CDP adapter`);
    });
    const timeout = options.timeout ?? this._navigationTimeout ?? this._defaultTimeout;
    // Subscribe before writing: the events can arrive before the evaluate reply, and a
    // load from an earlier document must not count, hence the wait for "init" first.
    /** @type {() => void} */
    let stop = () => {};
    const done = new Promise((resolve, reject) => {
      let sawInit = false;
      const seen = new Set();
      /** @type {ReturnType<typeof setTimeout> | undefined} */
      let timer;
      /** @param {string} name */
      const onLifecycle = (name) => {
        if (name === 'init') {
          sawInit = true;
          seen.clear();
          return;
        }
        if (!sawInit) {
          return;
        }
        seen.add(name);
        if (events.every((e) => seen.has(e))) {
          stop();
          resolve(undefined);
        }
      };
      /** @param {Error} error */
      const onTerminated = (error) => {
        stop();
        reject(error);
      };
      stop = () => {
        if (timer !== undefined) {
          clearTimeout(timer);
        }
        this._lifecycleListeners.delete(onLifecycle);
        this._terminationListeners.delete(onTerminated);
      };
      if (timeout > 0) {
        timer = setTimeout(() => {
          stop();
          reject(new Error(`Navigation timeout of ${timeout} ms exceeded`));
        }, timeout);
      }
      this._lifecycleListeners.add(onLifecycle);
      this._terminationListeners.add(onTerminated);
    });
    // Keep a timeout that fires while the write is still running from being unhandled.
    done.catch(() => {});
    try {
      await this._callFunction(SET_CONTENT_FN, [html]);
    } catch (error) {
      stop();
      throw error;
    }
    await done;
  }

  /**
   * Adds a script element with the content of a local file (inline, like Puppeteer
   * addScriptTag({path})). Returns nothing (Puppeteer returns an element handle).
   * @param {{path: string}} options
   * @returns {Promise<void>}
   */
  async addScriptTag(options) {
    this._assertOpen();
    if (!options || typeof options.path !== 'string' || options.path === '') {
      throw new Error('addScriptTag: only {path} is supported by the direct CDP adapter');
    }
    const extra = Object.keys(options).filter((key) => key !== 'path');
    if (extra.length > 0) {
      throw new Error(
        `addScriptTag: option(s) ${extra.join(', ')} not supported by the direct CDP adapter`
      );
    }
    let content = await fs.promises.readFile(options.path, 'utf8');
    content += `\n//# sourceURL=${options.path.replace(/\n/g, '')}`;
    await this._callFunction(ADD_SCRIPT_FN, [content]);
  }

  /**
   * @param {{width: number, height: number, deviceScaleFactor?: number, isMobile?: boolean, hasTouch?: boolean, isLandscape?: boolean}} viewport
   * @returns {Promise<void>}
   */
  async setViewport(viewport) {
    if (!viewport || !(viewport.width > 0) || !(viewport.height > 0)) {
      throw new Error('setViewport: width and height must be positive numbers');
    }
    await this._send('Emulation.setDeviceMetricsOverride', {
      width: Math.round(viewport.width),
      height: Math.round(viewport.height),
      deviceScaleFactor: viewport.deviceScaleFactor ?? 1,
      mobile: Boolean(viewport.isMobile),
      screenOrientation: viewport.isLandscape
        ? { angle: 90, type: 'landscapePrimary' }
        : { angle: 0, type: 'portraitPrimary' }
    });
    await this._send('Emulation.setTouchEmulationEnabled', { enabled: Boolean(viewport.hasTouch) });
  }

  /**
   * PNG screenshot of the viewport, a clip or the full page.
   * @param {{path?: string, type?: string, omitBackground?: boolean, fullPage?: boolean, clip?: {x: number, y: number, width: number, height: number, scale?: number}, encoding?: string}} [options]
   * @returns {Promise<Buffer | string>}
   */
  async screenshot(options = {}) {
    this._assertOpen();
    const allowed = ['path', 'type', 'omitBackground', 'fullPage', 'clip', 'encoding'];
    const extra = Object.keys(options).filter(
      (key) =>
        !allowed.includes(key) && options[/** @type {keyof typeof options} */ (key)] !== undefined
    );
    if (extra.length > 0) {
      throw new Error(
        `screenshot: option(s) ${extra.join(', ')} not supported by the direct CDP adapter`
      );
    }
    let type = options.type;
    if (type === undefined && options.path !== undefined) {
      type = path.extname(options.path).slice(1).toLowerCase() || 'png';
    }
    type = type ?? 'png';
    if (type !== 'png') {
      throw new Error(
        `screenshot: type "${type}" is not supported by the direct CDP adapter (png only)`
      );
    }
    const encoding = options.encoding ?? 'binary';
    if (encoding !== 'binary' && encoding !== 'base64') {
      throw new Error(`screenshot: encoding "${encoding}" is not supported`);
    }
    /** @type {{x: number, y: number, width: number, height: number, scale: number} | undefined} */
    let clip;
    let captureBeyondViewport = true;
    if (options.clip) {
      if (options.fullPage) {
        throw new Error("'clip' and 'fullPage' are mutually exclusive");
      }
      clip = roundRectangle(normalizeRectangle(options.clip));
      if (!(clip.width > 0) || !(clip.height > 0)) {
        throw new Error('screenshot: clip width and height must be positive');
      }
    } else if (!options.fullPage) {
      captureBeyondViewport = false;
    }
    let overridden = false;
    try {
      if (options.omitBackground) {
        await this._send('Emulation.setDefaultBackgroundColorOverride', {
          color: { r: 0, g: 0, b: 0, a: 0 }
        });
        overridden = true;
      }
      const { data } = await this._send('Page.captureScreenshot', {
        format: 'png',
        optimizeForSpeed: false,
        fromSurface: true,
        ...(clip ? { clip } : {}),
        captureBeyondViewport
      });
      const buffer = Buffer.from(String(data), 'base64');
      if (options.path) {
        await fs.promises.writeFile(options.path, buffer);
      }
      return encoding === 'base64' ? String(data) : buffer;
    } finally {
      if (overridden) {
        await this._send('Emulation.setDefaultBackgroundColorOverride', {}).catch(() => {});
      }
    }
  }

  /** @param {number} timeout */
  setDefaultTimeout(timeout) {
    this._defaultTimeout = timeout;
  }

  /** @param {number} timeout */
  setDefaultNavigationTimeout(timeout) {
    this._navigationTimeout = timeout;
  }

  /**
   * @param {string} event "console" or "pageerror"
   * @param {(arg: any) => void} handler
   * @returns {DirectPage}
   */
  on(event, handler) {
    if (event !== 'console' && event !== 'pageerror') {
      throw new Error(`page.on("${event}") is not supported by the direct CDP adapter`);
    }
    this._emitter.on(event, handler);
    return this;
  }

  /** @returns {string} */
  url() {
    return this._url;
  }

  /** @returns {boolean} */
  isClosed() {
    return this._closed;
  }

  /** @returns {Promise<void>} */
  async close() {
    if (this._closed) {
      return;
    }
    try {
      await this._conn.send('Target.closeTarget', { targetId: this._targetId });
    } finally {
      this._terminate('Page closed');
    }
  }
}

/**
 * @param {any} params Runtime.consoleAPICalled params
 * @returns {ConsoleMessage}
 */
function consoleMessage(params) {
  const type = params.type === 'warning' ? 'warn' : String(params.type);
  const args = Array.isArray(params.args) ? params.args : [];
  const text = args
    .map((/** @type {any} */ arg) => {
      if (arg.objectId) {
        return `JSHandle@${arg.subtype || arg.type}`;
      }
      try {
        return valueFromRemoteObject(arg);
      } catch {
        return String(arg.unserializableValue);
      }
    })
    .join(' ');
  return { type: () => type, text: () => text };
}

/**
 * @param {{x: number, y: number, width: number, height: number, scale?: number}} clip
 * @returns {{x: number, y: number, width: number, height: number, scale?: number}}
 */
function normalizeRectangle(clip) {
  return {
    ...clip,
    ...(clip.width < 0 ? { x: clip.x + clip.width, width: -clip.width } : {}),
    ...(clip.height < 0 ? { y: clip.y + clip.height, height: -clip.height } : {})
  };
}

/**
 * Rounds a clip like Puppeteer roundRectangle and sets scale 1 when absent.
 * @param {{x: number, y: number, width: number, height: number, scale?: number}} clip
 * @returns {{x: number, y: number, width: number, height: number, scale: number}}
 */
function roundRectangle(clip) {
  const x = Math.round(clip.x);
  const y = Math.round(clip.y);
  const width = Math.round(clip.width + clip.x - x);
  const height = Math.round(clip.height + clip.y - y);
  return { x, y, width, height, scale: clip.scale ?? 1 };
}

/**
 * Creates the isolated browser context used for this run.
 * @param {CdpConnection} conn
 * @returns {Promise<string>}
 */
async function createContext(conn) {
  // disposeOnDetach: if this client dies without close(), the browser drops the
  // context (and its pages) when the connection goes away.
  const { browserContextId } = await conn.send('Target.createBrowserContext', {
    disposeOnDetach: true
  });
  if (typeof browserContextId !== 'string' || browserContextId === '') {
    throw new Error('Target.createBrowserContext returned no browserContextId');
  }
  return browserContextId;
}

/**
 * Puppeteer-shaped browser over one CDP connection and one browser context.
 */
class DirectBrowser {
  /**
   * @param {CdpConnection} conn
   * @param {object} opts
   * @param {string} opts.browserContextId
   * @param {string} opts.wsEndpoint
   * @param {import("child_process").ChildProcess | null} opts.child
   * @param {string | null} opts.userDataDir
   * @param {() => Promise<void>} opts.shutdown
   */
  constructor(conn, opts) {
    this._conn = conn;
    this._browserContextId = opts.browserContextId;
    this._wsEndpoint = opts.wsEndpoint;
    this._child = opts.child;
    /** Temporary profile of a launched browser (null when attached). */
    this._userDataDir = opts.userDataDir;
    this._shutdown = opts.shutdown;
    /** @type {Set<DirectPage>} */
    this._pages = new Set();
    /** @type {Promise<void> | null} */
    this._closing = null;
  }

  /** @returns {Promise<DirectPage>} */
  async newPage() {
    if (this._closing) {
      throw new Error('Browser is closed');
    }
    const { targetId } = await this._conn.send('Target.createTarget', {
      url: 'about:blank',
      browserContextId: this._browserContextId
    });
    let sessionId;
    try {
      ({ sessionId } = await this._conn.send('Target.attachToTarget', { targetId, flatten: true }));
    } catch (error) {
      await this._conn.send('Target.closeTarget', { targetId }).catch(() => {});
      throw error;
    }
    this._conn.bindTarget(targetId, sessionId);
    // One proxy per page, stored and returned everywhere, so the closed-callback and
    // pages() see the same object the caller holds. The callback only runs on a later
    // event or close(), after surface is initialised.
    const page = new DirectPage(this._conn, targetId, sessionId, () => {
      this._pages.delete(surface);
    });
    const surface = strictSurface(page, 'page');
    this._pages.add(surface);
    try {
      await page._init();
    } catch (error) {
      await page.close().catch(() => {});
      throw error;
    }
    return surface;
  }

  /** @returns {Promise<DirectPage[]>} open pages created by this adapter */
  async pages() {
    return [...this._pages].filter((p) => !p.isClosed());
  }

  /** @returns {Promise<void>} */
  close() {
    if (!this._closing) {
      this._closing = this._shutdown();
    }
    return this._closing;
  }

  /** Drops the connection; a launched browser keeps running until close() or process exit. */
  async disconnect() {
    this._conn.dispose();
  }

  /** @returns {import("child_process").ChildProcess | null} */
  process() {
    return this._child;
  }

  /** @returns {string} */
  wsEndpoint() {
    return this._wsEndpoint;
  }
}

/**
 * Reads DevToolsActivePort (line 1: port, line 2: /devtools/browser/<uuid>).
 * @param {string} dir
 * @param {number} deadline epoch ms
 * @param {() => string | null} exitedWhy non-null once the browser is gone
 * @returns {Promise<{port: number, wsPath: string}>}
 */
async function waitForDevToolsActivePort(dir, deadline, exitedWhy) {
  const file = path.join(dir, 'DevToolsActivePort');
  for (;;) {
    const gone = exitedWhy();
    if (gone !== null) {
      throw new Error(gone);
    }
    let text = '';
    try {
      text = await fs.promises.readFile(file, 'utf8');
    } catch {
      // not written yet
    }
    const lines = text.split('\n').map((line) => line.trim());
    const port = lines[0] ?? '';
    const wsPath = lines[1] ?? '';
    // The uuid check also rejects a half-written file.
    if (/^\d+$/.test(port) && /^\/devtools\/browser\/[0-9a-f-]{36}$/i.test(wsPath)) {
      return { port: Number(port), wsPath };
    }
    if (Date.now() > deadline) {
      throw new Error(`Timed out waiting for ${file}`);
    }
    await delay(50);
  }
}

/**
 * Kills a launched browser with all of its helper processes, synchronously.
 * WHY the whole tree: under heavy load, Brave helpers (renderer, network service) were
 * seen orphaned (ppid 1) for minutes after the main process died, holding the deleted
 * profile. POSIX: the browser was spawned detached, so it leads a process group and a
 * negative pid kills the group. Windows: taskkill /T kills the tree (untested here).
 * @param {import("child_process").ChildProcess} child
 */
function killBrowserTree(child) {
  const pid = child.pid;
  if (pid === undefined) {
    return;
  }
  if (process.platform === 'win32') {
    try {
      execFileSync('taskkill', ['/T', '/F', '/PID', String(pid)], { stdio: 'ignore' });
    } catch {
      // already gone
    }
    return;
  }
  try {
    process.kill(-pid, 'SIGKILL');
  } catch {
    // group already empty
  }
  try {
    child.kill('SIGKILL');
  } catch {
    // already gone
  }
}
/** Signals that end the process without running "exit" listeners. @type {NodeJS.Signals[]} */
const CLEANUP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
/** Signal listeners installed by launchDirect, to tell them from the host program's. @type {WeakSet<Function>} */
const OWN_SIGNAL_HOOKS = new WeakSet();
const FORBIDDEN_ARG = /^--(remote-debugging-(port|pipe|address)|user-data-dir|headless)(=|$)/;

/**
 * Launches a Chromium-family browser headless with a fresh temporary profile and
 * connects to it over CDP. The child is killed and the profile removed on every
 * exit path: launch failure, close(), and process exit.
 * @param {{executablePath: string, args?: string[], timeout?: number}} options
 * @returns {Promise<DirectBrowser>}
 */
async function launchDirect(options) {
  const { executablePath, args = [], timeout = DEFAULT_LAUNCH_TIMEOUT_MS } = options || {};
  if (typeof executablePath !== 'string' || executablePath === '') {
    throw new TypeError('launchDirect: executablePath is required');
  }
  for (const arg of args) {
    if (FORBIDDEN_ARG.test(arg)) {
      throw new Error(`launchDirect: ${arg} is set by launchDirect itself`);
    }
  }
  const deadline = Date.now() + timeout;
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbb-cdp-'));
  /** @type {import("child_process").ChildProcess | null} */
  let child = null;
  /** @type {string | null} */
  let exitReason = null;
  let stderrTail = '';
  /** @type {Promise<void>} */
  let exited = Promise.resolve();
  let removed = false;

  // Synchronous last resort on process exit (no async work can run there).
  const exitHook = () => {
    if (child) {
      killBrowserTree(child);
    }
    if (!removed) {
      removed = true;
      try {
        fs.rmSync(userDataDir, { recursive: true, force: true, maxRetries: 3 });
      } catch {
        // best effort
      }
    }
  };
  // Ctrl-C, kill and a closed terminal do not run "exit" listeners, so each of those
  // signals gets the synchronous cleanup too, but only when the signal is going to end
  // the process: if the host program has its own listener for it, the host decides
  // (it can still call close(), and a normal exit runs exitHook). A signal listener
  // cancels the default termination, so the last of our hooks re-raises the signal
  // and the process ends as it would have; with several launched browsers each hook
  // cleans its own and only the last one re-raises. SIGKILL cannot be caught: that one
  // path can still leave the child and the profile behind.
  /** @type {Array<[NodeJS.Signals, () => void]>} */
  const signalHooks = CLEANUP_SIGNALS.map((signal) => {
    const onSignal = () => {
      const hostListeners = process
        .listeners(signal)
        .filter((listener) => !OWN_SIGNAL_HOOKS.has(listener));
      if (hostListeners.length > 0) {
        return;
      }
      removeHooks();
      exitHook();
      if (process.listenerCount(signal) === 0) {
        process.kill(process.pid, signal);
      }
    };
    OWN_SIGNAL_HOOKS.add(onSignal);
    return [signal, onSignal];
  });
  const removeHooks = () => {
    process.removeListener('exit', exitHook);
    for (const [signal, onSignal] of signalHooks) {
      process.removeListener(signal, onSignal);
    }
  };
  process.on('exit', exitHook);
  for (const [signal, onSignal] of signalHooks) {
    process.on(signal, onSignal);
  }

  const cleanup = async () => {
    removeHooks();
    if (child) {
      const wasRunning = exitReason === null;
      // Always, even after a clean Browser.close: helpers can outlive the main process.
      killBrowserTree(child);
      if (wasRunning) {
        await settleWithin(exited, CLOSE_GRACE_MS);
      }
    }
    if (!removed) {
      removed = true;
      // Retries: helper processes can still hold files for a moment after the kill.
      await fs.promises
        .rm(userDataDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
        .catch(() => {});
    }
  };

  try {
    const launched = spawn(
      executablePath,
      [
        '--headless=new',
        '--remote-debugging-port=0',
        `--user-data-dir=${userDataDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        ...args,
        'about:blank'
      ],
      // detached on POSIX: the browser leads its own process group, so cleanup can kill
      // it together with every helper (renderer, GPU, network), and a terminal Ctrl-C
      // reaches only this process, whose signal hook decides what happens.
      { stdio: ['ignore', 'ignore', 'pipe'], detached: process.platform !== 'win32' }
    );
    child = launched;
    exited = new Promise((resolve) => {
      launched.once('exit', (code, signal) => {
        exitReason = `browser exited (code ${code}, signal ${signal})`;
        resolve();
      });
      launched.once('error', (error) => {
        exitReason = `browser failed to start: ${error.message}`;
        resolve();
      });
    });
    // Always drain stderr, or a chatty browser blocks on a full pipe.
    if (launched.stderr) {
      launched.stderr.on('data', (chunk) => {
        stderrTail = (stderrTail + String(chunk)).slice(-4000);
      });
    }

    const { port, wsPath } = await waitForDevToolsActivePort(userDataDir, deadline, () =>
      exitReason === null
        ? null
        : `${exitReason} before DevTools was ready. stderr: ${stderrTail.trim()}`
    );
    const wsEndpoint = `ws://127.0.0.1:${port}${wsPath}`;
    const conn = await CdpConnection.connect(wsEndpoint, Math.max(1000, deadline - Date.now()));
    let browserContextId;
    try {
      browserContextId = await createContext(conn);
    } catch (error) {
      conn.dispose();
      throw error;
    }
    const contextId = browserContextId;
    const browser = new DirectBrowser(conn, {
      browserContextId: contextId,
      wsEndpoint,
      child: launched,
      userDataDir,
      shutdown: async () => {
        try {
          if (!conn.closed) {
            await conn
              .send(
                'Target.disposeBrowserContext',
                { browserContextId: contextId },
                undefined,
                CLOSE_GRACE_MS
              )
              .catch(() => {});
            await conn.send('Browser.close', {}, undefined, CLOSE_GRACE_MS).catch(() => {});
          }
          conn.dispose();
          await settleWithin(exited, CLOSE_GRACE_MS);
        } finally {
          await cleanup();
        }
      }
    });
    return strictSurface(browser, 'browser');
  } catch (error) {
    await cleanup();
    throw error;
  }
}

/**
 * Turns an attach address into a DevTools WebSocket URL: http(s)://host:port is
 * resolved through /json/version, ws(s):// is used as is. Non-loopback hosts are
 * refused unless allowRemote.
 * @param {string} url
 * @param {boolean} allowRemote
 * @param {number} limit timeout in ms for the HTTP request
 * @returns {Promise<string>}
 */
async function resolveWsEndpoint(url, allowRemote, limit) {
  const parsed = new URL(url);
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(parsed.protocol)) {
    throw new Error(`attachDirect: unsupported protocol ${parsed.protocol}`);
  }
  assertHostAllowed(parsed.hostname, allowRemote, 'to attach');
  if (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') {
    return url;
  }
  const response = await globalThis.fetch(new URL('/json/version', parsed), {
    signal: globalThis.AbortSignal.timeout(limit)
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} reading ${parsed.origin}/json/version`);
  }
  /** @type {any} */
  const version = await response.json();
  if (!version || typeof version.webSocketDebuggerUrl !== 'string') {
    throw new Error(`No webSocketDebuggerUrl in ${parsed.origin}/json/version`);
  }
  const wsEndpoint = version.webSocketDebuggerUrl;
  const wsParsed = new URL(wsEndpoint);
  if (wsParsed.protocol !== 'ws:' && wsParsed.protocol !== 'wss:') {
    throw new Error(`attachDirect: /json/version returned a non-WebSocket URL ${wsEndpoint}`);
  }
  // The endpoint chooses this URL, so it is checked too.
  assertHostAllowed(wsParsed.hostname, allowRemote, 'the webSocketDebuggerUrl');
  return wsEndpoint;
}

/**
 * Attaches to a running browser: http(s)://host:port (resolved through
 * /json/version) or a ws(s):// DevTools URL. Non-loopback hosts are refused unless
 * allowRemote. close() disposes only the context it created and disconnects; it
 * never sends Browser.close, so a shared browser keeps running.
 * @param {{url: string, allowRemote?: boolean, timeout?: number}} options
 * @returns {Promise<DirectBrowser>}
 */
async function attachDirect(options) {
  const { url, allowRemote = false, timeout } = options || {};
  if (typeof url !== 'string' || url === '') {
    throw new TypeError('attachDirect: url is required');
  }
  const limit = timeout ?? cdpTimeoutMs();
  const wsEndpoint = await resolveWsEndpoint(url, allowRemote, limit);
  const conn = await CdpConnection.connect(wsEndpoint, limit);
  let browserContextId;
  try {
    browserContextId = await createContext(conn);
  } catch (error) {
    conn.dispose();
    throw error;
  }
  const contextId = browserContextId;
  const browser = new DirectBrowser(conn, {
    browserContextId: contextId,
    wsEndpoint,
    child: null,
    userDataDir: null,
    shutdown: async () => {
      try {
        if (!conn.closed) {
          await conn
            .send(
              'Target.disposeBrowserContext',
              { browserContextId: contextId },
              undefined,
              CLOSE_GRACE_MS
            )
            .catch(() => {});
        }
      } finally {
        conn.dispose();
      }
    }
  });
  return strictSurface(browser, 'browser');
}

module.exports = {
  launchDirect,
  attachDirect,
  resolveWsEndpoint,
  DEFAULT_VIEWPORT,
  // Exposed for unit tests; not part of the adapter surface.
  _internal: {
    CdpConnection,
    cdpTimeoutMs,
    isLoopbackHost,
    stringifyFunction,
    createEvaluationError,
    valueFromRemoteObject
  }
};
