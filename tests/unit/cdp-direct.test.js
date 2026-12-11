/**
 * @file Tests for lib/cdp-direct.cjs, the direct CDP client and page adapter.
 *
 * Unit tests run against a fake CDP endpoint (an http server for /json/version
 * plus a ws WebSocket server) that records every method it receives, so the
 * tests can assert what was sent (for example that attach never sends
 * Browser.close). One integration test drives a real Brave and checks that no
 * process or temporary profile is left behind; it is skipped when Brave is absent.
 */

import { describe, it, expect, afterEach, vi } from 'vitest';
import { createRequire } from 'module';
import { execFileSync, spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import http from 'http';
import { WebSocketServer } from 'ws';

const require = createRequire(import.meta.url);
const { launchDirect, attachDirect, _internal } = require('../../lib/cdp-direct.cjs');
const { CdpConnection, isLoopbackHost, cdpTimeoutMs } = _internal;

const SESSION = 'S1';
const FRAME = 'F1';
const CONTEXT_ID = 7;

/**
 * Default replies of the fake browser: one context, one target, one session
 * whose main frame F1 has the default execution context 7.
 */
const DEFAULT_HANDLERS = {
  'Target.createBrowserContext': (c) => c.reply({ browserContextId: 'CTX1' }),
  'Target.createTarget': (c) => c.reply({ targetId: 'T1' }),
  'Target.attachToTarget': (c) => c.reply({ sessionId: SESSION }),
  'Page.getFrameTree': (c) =>
    c.reply({ frameTree: { frame: { id: FRAME, loaderId: 'L1', url: 'about:blank' } } }),
  'Runtime.enable': (c) => {
    c.event('Runtime.executionContextCreated', {
      context: {
        id: CONTEXT_ID,
        origin: '',
        name: '',
        auxData: { frameId: FRAME, isDefault: true }
      }
    });
    c.reply({});
  }
};

/** @type {Array<{close: () => Promise<void>}>} */
const openFakes = [];

/**
 * Starts a fake CDP endpoint on 127.0.0.1.
 * @param {Record<string, (c: any) => void>} [handlers] per-method overrides
 * @param {{wsUrl?: string}} [opts] webSocketDebuggerUrl to advertise
 */
async function startFakeCdp(handlers = {}, opts = {}) {
  const received = [];
  const sockets = new Set();
  let port = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/json/version') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          Browser: 'Fake/1.0',
          webSocketDebuggerUrl: opts.wsUrl ?? `ws://127.0.0.1:${port}/devtools/browser/fake`
        })
      );
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  const wss = new WebSocketServer({ server });
  wss.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('message', (data) => {
      const msg = JSON.parse(String(data));
      received.push(msg);
      const send = (obj) => socket.send(JSON.stringify(obj));
      const c = {
        msg,
        socket,
        reply: (result) =>
          send({ id: msg.id, result, ...(msg.sessionId ? { sessionId: msg.sessionId } : {}) }),
        error: (message) => send({ id: msg.id, error: { code: -32000, message } }),
        event: (method, params, sessionId = SESSION) => send({ method, params, sessionId }),
        browserEvent: (method, params) => send({ method, params }),
        raw: send
      };
      const handler = handlers[msg.method] ?? DEFAULT_HANDLERS[msg.method];
      if (handler) {
        handler(c);
      } else {
        c.reply({});
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
  const fake = {
    port,
    httpUrl: `http://127.0.0.1:${port}`,
    wsUrl: `ws://127.0.0.1:${port}/devtools/browser/fake`,
    received,
    methods: () => received.map((m) => m.method),
    find: (method) => received.filter((m) => m.method === method),
    close: async () => {
      for (const s of sockets) {
        s.terminate();
      }
      wss.close();
      await new Promise((resolve) => server.close(resolve));
    }
  };
  openFakes.push(fake);
  return fake;
}

afterEach(async () => {
  vi.unstubAllEnvs();
  while (openFakes.length > 0) {
    await openFakes.pop().close();
  }
});

describe('cdp-direct: connection', () => {
  it('matches replies to calls by id, whatever the reply order', async () => {
    let heldA = null;
    const fake = await startFakeCdp({
      'Test.a': (c) => {
        heldA = c;
      },
      'Test.b': (c) => {
        c.raw({ id: 99999, result: { stray: true } }); // unknown id: ignored
        c.reply({ which: 'b' });
        heldA.reply({ which: 'a' });
      }
    });
    const conn = await CdpConnection.connect(fake.wsUrl, 2000);
    const a = conn.send('Test.a');
    const b = conn.send('Test.b');
    await expect(b).resolves.toEqual({ which: 'b' });
    await expect(a).resolves.toEqual({ which: 'a' });
    conn.dispose();
  });

  it('times out a call with no reply and ignores the late reply', async () => {
    let held = null;
    const fake = await startFakeCdp({
      'Test.never': (c) => {
        held = c;
      }
    });
    const conn = await CdpConnection.connect(fake.wsUrl, 2000);
    await expect(conn.send('Test.never', {}, undefined, 100)).rejects.toThrow(
      'CDP Test.never timed out after 100ms'
    );
    held.reply({ late: true });
    await expect(conn.send('Test.ok')).resolves.toEqual({});
    conn.dispose();
  });

  it('takes the default timeout from SVG_BBOX_CDP_TIMEOUT (milliseconds)', async () => {
    const fake = await startFakeCdp({ 'Test.never': () => {} });
    const conn = await CdpConnection.connect(fake.wsUrl, 2000);
    vi.stubEnv('SVG_BBOX_CDP_TIMEOUT', '80');
    expect(cdpTimeoutMs()).toBe(80);
    await expect(conn.send('Test.never')).rejects.toThrow('timed out after 80ms');
    vi.stubEnv('SVG_BBOX_CDP_TIMEOUT', 'soon');
    expect(() => cdpTimeoutMs()).toThrow(/SVG_BBOX_CDP_TIMEOUT/);
    await expect(conn.send('Test.never')).rejects.toThrow(/SVG_BBOX_CDP_TIMEOUT/);
    conn.dispose();
  });

  it('rejects pending calls when the socket closes, and later calls at once', async () => {
    const fake = await startFakeCdp({ 'Test.hang': (c) => c.socket.close() });
    const conn = await CdpConnection.connect(fake.wsUrl, 2000);
    await expect(conn.send('Test.hang', {}, undefined, 10000)).rejects.toThrow(
      'CDP Test.hang failed: CDP socket closed'
    );
    const started = Date.now();
    await expect(conn.send('Test.after', {}, undefined, 10000)).rejects.toThrow(/socket closed/);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it('turns a CDP error reply into a rejection naming the method', async () => {
    const fake = await startFakeCdp({ 'Test.bad': (c) => c.error('No such thing') });
    const conn = await CdpConnection.connect(fake.wsUrl, 2000);
    await expect(conn.send('Test.bad')).rejects.toThrow('CDP Test.bad failed: No such thing');
    conn.dispose();
  });
});

describe('cdp-direct: page adapter', () => {
  it('evaluate sends Runtime.callFunctionOn with returnByValue and awaitPromise', async () => {
    const fake = await startFakeCdp({
      'Runtime.callFunctionOn': (c) => c.reply({ result: { type: 'number', value: 42 } })
    });
    const browser = await attachDirect({ url: fake.httpUrl });
    const page = await browser.newPage();
    await expect(page.evaluate((a, b) => a.x + b, { x: 1 }, NaN)).resolves.toBe(42);
    const [call] = fake.find('Runtime.callFunctionOn');
    expect(call.sessionId).toBe(SESSION);
    expect(call.params).toMatchObject({
      executionContextId: CONTEXT_ID,
      returnByValue: true,
      awaitPromise: true,
      arguments: [{ value: { x: 1 } }, { unserializableValue: 'NaN' }]
    });
    expect(call.params.functionDeclaration).toContain('a.x + b');
    await browser.close();
  });

  it('returns unserializable values like Puppeteer', async () => {
    const fake = await startFakeCdp({
      'Runtime.callFunctionOn': (c) =>
        c.reply({ result: { type: 'number', unserializableValue: '-Infinity' } })
    });
    const browser = await attachDirect({ url: fake.httpUrl });
    const page = await browser.newPage();
    await expect(page.evaluate(() => -Infinity)).resolves.toBe(-Infinity);
    await browser.close();
  });

  it('rejects evaluate with the page error from exceptionDetails', async () => {
    const fake = await startFakeCdp({
      'Runtime.callFunctionOn': (c) =>
        c.reply({
          result: { type: 'object', subtype: 'error', objectId: 'o1' },
          exceptionDetails: {
            exceptionId: 1,
            text: 'Uncaught',
            lineNumber: 0,
            columnNumber: 0,
            exception: {
              type: 'object',
              subtype: 'error',
              className: 'TypeError',
              description: 'TypeError: boom\n    at <anonymous>:1:7',
              objectId: 'o1'
            },
            stackTrace: {
              callFrames: [{ functionName: '', url: '', lineNumber: 0, columnNumber: 6 }]
            }
          }
        })
    });
    const browser = await attachDirect({ url: fake.httpUrl });
    const page = await browser.newPage();
    const error = await page.evaluate(() => null).catch((e) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('TypeError');
    expect(error.message).toBe('boom');
    await browser.close();
  });

  it('rejects pending page calls when the target crashes or detaches', async () => {
    const fake = await startFakeCdp({
      'Runtime.callFunctionOn': (c) => c.event('Inspector.targetCrashed', {})
    });
    const browser = await attachDirect({ url: fake.httpUrl });
    const page = await browser.newPage();
    await expect(page.evaluate(() => 1)).rejects.toThrow(/Target crashed/);
    expect(page.isClosed()).toBe(true);
    await expect(browser.pages()).resolves.toHaveLength(0);
    await browser.close();

    const fake2 = await startFakeCdp({
      'Runtime.callFunctionOn': (c) =>
        c.browserEvent('Target.detachedFromTarget', { sessionId: SESSION })
    });
    const browser2 = await attachDirect({ url: fake2.httpUrl });
    const page2 = await browser2.newPage();
    await expect(page2.evaluate(() => 1)).rejects.toThrow(/Target detached/);
    await browser2.close();
  });

  it('setContent writes the document and waits for load after init', async () => {
    const fake = await startFakeCdp({
      'Runtime.callFunctionOn': (c) => {
        // A stale load from the previous document must not count.
        c.event('Page.lifecycleEvent', {
          frameId: FRAME,
          loaderId: 'L1',
          name: 'load',
          timestamp: 1
        });
        c.event('Page.lifecycleEvent', {
          frameId: FRAME,
          loaderId: 'L1',
          name: 'init',
          timestamp: 2
        });
        c.event('Page.lifecycleEvent', {
          frameId: FRAME,
          loaderId: 'L1',
          name: 'DOMContentLoaded',
          timestamp: 3
        });
        c.event('Page.lifecycleEvent', {
          frameId: FRAME,
          loaderId: 'L1',
          name: 'load',
          timestamp: 4
        });
        c.reply({ result: { type: 'undefined' } });
      }
    });
    const browser = await attachDirect({ url: fake.httpUrl });
    const page = await browser.newPage();
    await page.setContent('<svg/>');
    const [call] = fake.find('Runtime.callFunctionOn');
    expect(call.params.functionDeclaration).toContain('document.open()');
    expect(call.params.arguments).toEqual([{ value: '<svg/>' }]);
    expect(fake.methods()).toContain('Page.setLifecycleEventsEnabled');
    await browser.close();
  });

  it('setContent times out when no load follows init', async () => {
    const fake = await startFakeCdp({
      'Runtime.callFunctionOn': (c) => {
        c.event('Page.lifecycleEvent', {
          frameId: FRAME,
          loaderId: 'L1',
          name: 'load',
          timestamp: 1
        });
        c.reply({ result: { type: 'undefined' } });
      }
    });
    const browser = await attachDirect({ url: fake.httpUrl });
    const page = await browser.newPage();
    await expect(page.setContent('<svg/>', { timeout: 200 })).rejects.toThrow(
      'Navigation timeout of 200 ms exceeded'
    );
    await expect(page.setContent('<svg/>', { waitUntil: 'networkidle0' })).rejects.toThrow(
      /not supported/
    );
    await browser.close();
  });

  it('screenshot clip uses scale 1 and captureBeyondViewport, omitBackground is reset', async () => {
    const png = Buffer.from('fake-png');
    const fake = await startFakeCdp({
      'Page.captureScreenshot': (c) => c.reply({ data: png.toString('base64') })
    });
    const browser = await attachDirect({ url: fake.httpUrl });
    const page = await browser.newPage();
    const out = await page.screenshot({
      clip: { x: 0.4, y: 1, width: 10.2, height: 5 },
      omitBackground: true
    });
    expect(Buffer.compare(out, png)).toBe(0);
    const shot = fake.find('Page.captureScreenshot')[0];
    expect(shot.params).toMatchObject({
      format: 'png',
      captureBeyondViewport: true,
      clip: { x: 0, y: 1, width: 11, height: 5, scale: 1 }
    });
    const overrides = fake.find('Emulation.setDefaultBackgroundColorOverride');
    expect(overrides.map((m) => m.params)).toEqual([{ color: { r: 0, g: 0, b: 0, a: 0 } }, {}]);
    const order = fake
      .methods()
      .filter(
        (m) => m === 'Page.captureScreenshot' || m === 'Emulation.setDefaultBackgroundColorOverride'
      );
    expect(order).toEqual([
      'Emulation.setDefaultBackgroundColorOverride',
      'Page.captureScreenshot',
      'Emulation.setDefaultBackgroundColorOverride'
    ]);
    await page.screenshot();
    expect(fake.find('Page.captureScreenshot')[1].params.captureBeyondViewport).toBe(false);
    await expect(page.screenshot({ type: 'jpeg' })).rejects.toThrow(/png only/);
    await browser.close();
  });

  it('applies the 800x600 default viewport and forwards console and pageerror', async () => {
    const fake = await startFakeCdp({
      'Test.noop': () => {},
      'Runtime.callFunctionOn': (c) => {
        c.event('Runtime.consoleAPICalled', {
          type: 'warning',
          args: [
            { type: 'string', value: 'hi' },
            { type: 'number', value: 3 },
            { type: 'object', objectId: 'o2' }
          ],
          executionContextId: CONTEXT_ID,
          timestamp: 1
        });
        c.event('Runtime.exceptionThrown', {
          timestamp: 1,
          exceptionDetails: {
            exceptionId: 2,
            text: 'Uncaught',
            lineNumber: 0,
            columnNumber: 0,
            exception: {
              type: 'object',
              subtype: 'error',
              className: 'Error',
              description: 'Error: bad',
              objectId: 'o3'
            }
          }
        });
        c.reply({ result: { type: 'undefined' } });
      }
    });
    const browser = await attachDirect({ url: fake.httpUrl });
    const page = await browser.newPage();
    expect(fake.find('Emulation.setDeviceMetricsOverride')[0].params).toMatchObject({
      width: 800,
      height: 600,
      deviceScaleFactor: 1,
      mobile: false
    });
    const logs = [];
    const errors = [];
    page.on('console', (msg) => logs.push([msg.type(), msg.text()]));
    page.on('pageerror', (err) => errors.push(err));
    await page.evaluate(() => undefined);
    expect(logs).toEqual([['warn', 'hi 3 JSHandle@object']]);
    expect(errors[0]).toBeInstanceOf(Error);
    expect(errors[0].message).toBe('bad');
    expect(() => page.on('request', () => {})).toThrow(/not supported/);
    expect(page.url()).toBe('about:blank');
    await browser.close();
  });

  it('throws on Puppeteer members outside the supported surface', async () => {
    const fake = await startFakeCdp();
    const browser = await attachDirect({ url: fake.httpUrl });
    expect(() => browser.createBrowserContext()).toThrow(
      /browser.createBrowserContext is not supported/
    );
    const page = await browser.newPage();
    expect(() => page.goto('https://example.com')).toThrow(/page.goto is not supported/);
    expect(browser.process()).toBeNull();
    expect(browser.wsEndpoint()).toBe(fake.wsUrl);
    await browser.close();
  });
});

describe('cdp-direct: attachDirect', () => {
  it('disposes only its own context on close and never sends Browser.close', async () => {
    const fake = await startFakeCdp();
    const browser = await attachDirect({ url: fake.httpUrl });
    const page = await browser.newPage();
    expect(fake.find('Target.createTarget')[0].params.browserContextId).toBe('CTX1');
    await page.close();
    expect(page.isClosed()).toBe(true);
    await browser.close();
    const disposed = fake.find('Target.disposeBrowserContext');
    expect(disposed).toHaveLength(1);
    expect(disposed[0].params).toEqual({ browserContextId: 'CTX1' });
    expect(fake.methods()).not.toContain('Browser.close');
    await expect(browser.newPage()).rejects.toThrow(/closed/);
  });

  it('pages() returns the object newPage() returned and drops it after close', async () => {
    const fake = await startFakeCdp();
    const browser = await attachDirect({ url: fake.httpUrl });
    const page = await browser.newPage();
    const listed = await browser.pages();
    expect(listed).toHaveLength(1);
    expect(listed[0]).toBe(page);
    await page.close();
    await expect(browser.pages()).resolves.toEqual([]);
    await browser.close();
  });
  it('never sends Browser.close when a page fails to open either', async () => {
    const fake = await startFakeCdp({
      'Target.createTarget': (c) => c.error('no targets for you')
    });
    const browser = await attachDirect({
      url: `ws://127.0.0.1:${(await startFakeCdp()).port}/devtools/browser/fake`
    });
    await browser.close();
    const browser2 = await attachDirect({ url: fake.wsUrl });
    await expect(browser2.newPage()).rejects.toThrow('no targets for you');
    await browser2.close();
    expect(fake.methods()).toContain('Target.disposeBrowserContext');
    expect(fake.methods()).not.toContain('Browser.close');
  });

  it('refuses non-loopback hosts unless allowRemote', async () => {
    await expect(attachDirect({ url: 'http://192.168.1.20:9222' })).rejects.toThrow(/non-loopback/);
    await expect(attachDirect({ url: 'ws://example.com:9222/devtools/browser/x' })).rejects.toThrow(
      /non-loopback/
    );
    await expect(attachDirect({ url: 'file:///tmp/x' })).rejects.toThrow(/unsupported protocol/);
    const fake = await startFakeCdp({}, { wsUrl: 'ws://10.0.0.5:9222/devtools/browser/x' });
    await expect(attachDirect({ url: fake.httpUrl })).rejects.toThrow(/webSocketDebuggerUrl/);
    expect(fake.received).toHaveLength(0);
  });

  it('classifies loopback hosts', () => {
    for (const host of ['localhost', '127.0.0.1', '127.1.2.3', '[::1]', '::1']) {
      expect(isLoopbackHost(host)).toBe(true);
    }
    for (const host of [
      '0.0.0.0',
      '10.0.0.5',
      'example.com',
      'localhost.example.com',
      '::ffff:7f00:1'
    ]) {
      expect(isLoopbackHost(host)).toBe(false);
    }
  });
});

describe('cdp-direct: launchDirect argument checks', () => {
  it('rejects a missing executable path and flags it owns', async () => {
    await expect(launchDirect({})).rejects.toThrow(/executablePath is required/);
    await expect(
      launchDirect({ executablePath: '/x', args: ['--user-data-dir=/tmp/y'] })
    ).rejects.toThrow(/set by launchDirect itself/);
  });

  it('removes the temp profile when the executable cannot start', async () => {
    const before = new Set(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('sbb-cdp-')));
    await expect(
      launchDirect({ executablePath: '/nonexistent/sbb-cdp-no-browser', timeout: 5000 })
    ).rejects.toThrow(/failed to start|exited/);
    const after = fs
      .readdirSync(os.tmpdir())
      .filter((n) => n.startsWith('sbb-cdp-') && !before.has(n));
    expect(after).toEqual([]);
  });
});

/**
 * Pids of every descendant of rootPid, from one snapshot of the process table.
 * @param {number} rootPid
 */
function descendantPids(rootPid) {
  const table = execFileSync('ps', ['-axo', 'pid=,ppid='], { encoding: 'utf8' });
  const children = new Map();
  for (const line of table.split('\n')) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (pid && ppid) {
      if (!children.has(ppid)) {
        children.set(ppid, []);
      }
      children.get(ppid).push(pid);
    }
  }
  const found = [];
  const stack = [rootPid];
  while (stack.length > 0) {
    for (const child of children.get(stack.pop()) ?? []) {
      found.push(child);
      stack.push(child);
    }
  }
  return found;
}

/** @param {number} pid */
function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

/**
 * Polls until none of the pids is alive (or 5 s pass) and returns the survivors.
 * @param {number[]} pids
 */
async function survivors(pids) {
  let alive = pids.filter(isAlive);
  for (let i = 0; i < 50 && alive.length > 0; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    alive = alive.filter(isAlive);
  }
  return alive;
}

const describeUnix = process.platform === 'win32' ? describe.skip : describe;

describeUnix('cdp-direct: launchDirect failure paths', () => {
  it('removes the profile when the browser exits before DevTools is ready', async () => {
    // node rejects --headless=new and exits at once, before any DevToolsActivePort.
    const before = new Set(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('sbb-cdp-')));
    await expect(
      launchDirect({ executablePath: process.execPath, timeout: 10000 })
    ).rejects.toThrow(/browser exited \(code \d+.*before DevTools was ready/);
    const after = fs
      .readdirSync(os.tmpdir())
      .filter((n) => n.startsWith('sbb-cdp-') && !before.has(n));
    expect(after).toEqual([]);
  });

  it('kills a live child and removes the profile when DevTools never appears', async () => {
    // WHY a script, not /usr/bin/yes: GNU yes (Linux CI) rejects --headless=new and
    // exits at once, so the timeout path was never reached there. This script
    // ignores every flag and stays alive, never writing DevToolsActivePort, so only
    // the launch timeout can end it. The loop (not one long sleep) keeps a stray
    // grandchild short-lived if the kill reaches only the shell.
    const fakeDir = fs.mkdtempSync(`${os.tmpdir()}/sbb-fakebrowser-`);
    const fake = `${fakeDir}/fake-browser`;
    fs.writeFileSync(fake, '#!/bin/sh\nwhile :; do sleep 1; done\n');
    fs.chmodSync(fake, 0o755);
    try {
      const before = new Set(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('sbb-cdp-')));
      await expect(launchDirect({ executablePath: fake, timeout: 500 })).rejects.toThrow(
        /Timed out waiting for .*DevToolsActivePort/
      );
      const after = fs
        .readdirSync(os.tmpdir())
        .filter((n) => n.startsWith('sbb-cdp-') && !before.has(n));
      expect(after).toEqual([]);
      const ours = (line) => line.includes(fake) && line.includes('--remote-debugging-port=0');
      let left = processesMentioning('sbb-cdp-').filter(ours);
      for (let i = 0; i < 50 && left.length > 0; i++) {
        await new Promise((resolve) => setTimeout(resolve, 100));
        left = processesMentioning('sbb-cdp-').filter(ours);
      }
      expect(left).toEqual([]);
    } finally {
      fs.rmSync(fakeDir, { recursive: true, force: true });
    }
  });
});
const BRAVE = '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser';
const hasBrave = fs.existsSync(BRAVE);

/**
 * Lines of the process table that mention the given text. The table is captured
 * first and searched in this process, so the search never matches itself.
 * @param {string} text
 */
function processesMentioning(text) {
  const table = execFileSync('ps', ['-axo', 'pid=,command='], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024
  });
  return table.split('\n').filter((line) => line.includes(text));
}

describe.skipIf(!hasBrave)('cdp-direct: real Brave (integration)', () => {
  it('renders, measures and screenshots, then leaves no process or temp dir', async () => {
    const browser = await launchDirect({ executablePath: BRAVE });
    const child = browser.process();
    const dir = browser._userDataDir;
    let helperPids = [];
    let closed = false;
    try {
      expect(fs.existsSync(dir)).toBe(true);
      expect(browser.wsEndpoint()).toMatch(/^ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\//);
      const page = await browser.newPage();
      await page.setContent(
        '<!DOCTYPE html><html><body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="100" height="50"><rect id="r" x="10" y="5" width="30" height="20" fill="red"/></svg></body></html>'
      );
      const bbox = await page.evaluate((id) => {
        const b = document.getElementById(id).getBBox();
        return { x: b.x, y: b.y, width: b.width, height: b.height };
      }, 'r');
      expect(bbox).toEqual({ x: 10, y: 5, width: 30, height: 20 });

      const png = await page.screenshot({
        clip: { x: 0, y: 0, width: 50, height: 30 },
        omitBackground: true
      });
      expect(png.subarray(1, 4).toString('latin1')).toBe('PNG');
      expect(png.readUInt32BE(16)).toBe(50);
      expect(png.readUInt32BE(20)).toBe(30);

      await page.setContent(
        '<!DOCTYPE html><body style="margin:0"><div style="height:1500px"></div></body>',
        {
          waitUntil: 'domcontentloaded'
        }
      );
      const full = await page.screenshot({ fullPage: true });
      expect(full.readUInt32BE(20)).toBe(1500);
      const viewportOnly = await page.screenshot();
      expect(viewportOnly.readUInt32BE(16)).toBe(800);
      expect(viewportOnly.readUInt32BE(20)).toBe(600);

      // Helper processes (renderer, GPU, utility) are children of the browser
      // process; record them now so the check after close can fail.
      helperPids = descendantPids(child.pid);
      expect(helperPids.length).toBeGreaterThan(0);

      await browser.close();
      closed = true;
    } finally {
      if (!closed) {
        await browser.close();
      }
    }
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
    expect(fs.existsSync(dir)).toBe(false);
    let leftovers = processesMentioning(dir);
    for (let i = 0; i < 50 && leftovers.length > 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      leftovers = processesMentioning(dir);
    }
    expect(leftovers).toEqual([]);
    expect(await survivors([child.pid, ...helperPids])).toEqual([]);
  }, 120000);

  it.each(['SIGTERM', 'SIGINT'])(
    'kills the browser and removes the profile when the parent gets %s',
    async (signal) => {
      // A separate node process launches Brave and is then signalled: the launcher's
      // signal hook must clean up and re-raise so the process still ends by the signal.
      const script = [
        'const { launchDirect } = require(' +
          JSON.stringify(require.resolve('../../lib/cdp-direct.cjs')) +
          ');',
        'launchDirect({ executablePath: ' + JSON.stringify(BRAVE) + ' }).then(',
        '  (b) => { process.stdout.write(JSON.stringify({ pid: b.process().pid, dir: b._userDataDir }) + "\\n"); setInterval(() => {}, 1000); },',
        '  (e) => { console.error(e); process.exit(2); }',
        ');'
      ].join('\n');
      const parent = spawn(process.execPath, ['-e', script], {
        stdio: ['ignore', 'pipe', 'inherit']
      });
      const exited = new Promise((resolve) =>
        parent.once('exit', (code, sig) => resolve({ code, sig }))
      );
      let out = '';
      const info = await new Promise((resolve, reject) => {
        parent.stdout.on('data', (chunk) => {
          out += String(chunk);
          const nl = out.indexOf('\n');
          if (nl >= 0) {
            resolve(JSON.parse(out.slice(0, nl)));
          }
        });
        exited.then(() => reject(new Error('launcher process exited before reporting')));
      });
      expect(fs.existsSync(info.dir)).toBe(true);
      const helpers = descendantPids(info.pid);
      expect(helpers.length).toBeGreaterThan(0);
      parent.kill(signal);
      const result = await exited;
      expect(result.sig).toBe(signal);
      expect(await survivors([info.pid, ...helpers])).toEqual([]);
      expect(fs.existsSync(info.dir)).toBe(false);
    },
    120000
  );
});

/**
 * Runs a node process from the given source lines (LIB and BRAVE are defined for
 * it) and resolves with the first JSON line it prints, plus its exit promise.
 * @param {string[]} lines
 */
async function startLauncher(lines) {
  const script = [
    'const { launchDirect } = require(' +
      JSON.stringify(require.resolve('../../lib/cdp-direct.cjs')) +
      ');',
    'const BRAVE = ' + JSON.stringify(BRAVE) + ';',
    'const report = (obj) => process.stdout.write(JSON.stringify(obj) + "\\n");',
    ...lines
  ].join('\n');
  const proc = spawn(process.execPath, ['-e', script], { stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = new Promise((resolve) => proc.once('exit', (code, sig) => resolve({ code, sig })));
  let out = '';
  /** @type {Array<(value: any) => void>} */
  const waiters = [];
  /** @type {any[]} */
  const messages = [];
  proc.stdout.on('data', (chunk) => {
    out += String(chunk);
    let nl;
    while ((nl = out.indexOf('\n')) >= 0) {
      messages.push(JSON.parse(out.slice(0, nl)));
      out = out.slice(nl + 1);
      while (waiters.length > 0 && messages.length > 0) {
        waiters.shift()(messages.shift());
      }
    }
  });
  const next = () =>
    new Promise((resolve, reject) => {
      if (messages.length > 0) {
        resolve(messages.shift());
        return;
      }
      waiters.push(resolve);
      exited.then(() => reject(new Error('launcher process exited before reporting')));
    });
  return { proc, exited, next };
}

describe.skipIf(!hasBrave)(
  'cdp-direct: signal cleanup with several browsers or a host handler',
  () => {
    it('cleans up two launched browsers on one SIGTERM and still ends by the signal', async () => {
      const { proc, exited, next } = await startLauncher([
        'Promise.all([launchDirect({ executablePath: BRAVE }), launchDirect({ executablePath: BRAVE })]).then(',
        '  (bs) => { report(bs.map((b) => ({ pid: b.process().pid, dir: b._userDataDir }))); setInterval(() => {}, 1000); },',
        '  (e) => { console.error(e); process.exit(2); }',
        ');'
      ]);
      const infos = await next();
      expect(infos).toHaveLength(2);
      const pids = infos.flatMap((i) => [i.pid, ...descendantPids(i.pid)]);
      proc.kill('SIGTERM');
      const result = await exited;
      expect(result.sig).toBe('SIGTERM');
      expect(await survivors(pids)).toEqual([]);
      for (const info of infos) {
        expect(fs.existsSync(info.dir)).toBe(false);
      }
    }, 120000);

    it('leaves the browser to a host SIGTERM handler, which can still close it', async () => {
      // The host listener is added after launch, so the launcher hook runs first and
      // must not kill the browser the host is about to shut down itself.
      const { proc, exited, next } = await startLauncher([
        'launchDirect({ executablePath: BRAVE }).then((b) => {',
        '  const pid = b.process().pid;',
        '  process.on("SIGTERM", async () => {',
        '    let alive = true; try { process.kill(pid, 0); } catch { alive = false; }',
        '    report({ hostSawAlive: alive, dirExists: require("fs").existsSync(b._userDataDir) });',
        '    await b.close();',
        '    process.exit(0);',
        '  });',
        '  report({ pid, dir: b._userDataDir });',
        '  setInterval(() => {}, 1000);',
        '}, (e) => { console.error(e); process.exit(2); });'
      ]);
      const info = await next();
      const pids = [info.pid, ...descendantPids(info.pid)];
      proc.kill('SIGTERM');
      const seen = await next();
      expect(seen).toEqual({ hostSawAlive: true, dirExists: true });
      const result = await exited;
      expect(result).toEqual({ code: 0, sig: null });
      expect(await survivors(pids)).toEqual([]);
      expect(fs.existsSync(info.dir)).toBe(false);
    }, 120000);
  }
);

describe.skipIf(!hasBrave)('cdp-direct: node exit after close', () => {
  // TRDD-35TMIRXG: the grace timer that close() raced against the browser exit was
  // never cleared, so node stayed alive until it fired, about 5 s later.
  it('lets node exit within 1 s of the browser closing, leaving nothing behind', async () => {
    // The child times itself, so a slow parent cannot add to the measured gap.
    const script = [
      'const fs = require("fs");',
      'const { launchDirect } = require(' +
        JSON.stringify(require.resolve('../../lib/cdp-direct.cjs')) +
        ');',
      'let goneAt = 0;',
      'let dir = "";',
      'let timers = -1;',
      'process.on("exit", () => fs.writeSync(1, JSON.stringify({ lingerMs: Date.now() - goneAt, timers, dir })));',
      'launchDirect({ executablePath: ' + JSON.stringify(BRAVE) + ' }).then(async (b) => {',
      '  dir = b._userDataDir;',
      '  b.process().once("exit", () => { goneAt = Date.now(); });',
      '  await b.close();',
      '  timers = process.getActiveResourcesInfo().filter((r) => r === "Timeout").length;',
      '});'
    ].join('\n');
    const out = execFileSync(process.execPath, ['-e', script], {
      encoding: 'utf8',
      timeout: 90000
    });
    const { lingerMs, timers, dir } = JSON.parse(out);
    // Fails on a leftover timer however long the browser took to exit; the time
    // check alone passes when a slow browser has already used up most of the 5 s.
    expect(timers).toBe(0);
    expect(lingerMs).toBeLessThan(1000);
    expect(fs.existsSync(dir)).toBe(false);
    let leftovers = processesMentioning(dir);
    for (let i = 0; i < 50 && leftovers.length > 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      leftovers = processesMentioning(dir);
    }
    expect(leftovers).toEqual([]);
  }, 120000);
});
