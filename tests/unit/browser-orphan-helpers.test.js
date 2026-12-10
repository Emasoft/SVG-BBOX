/**
 * Regression test for TRDD-NMBE4SZ7: a CLI saved its result and node never exited.
 *
 * Cause (measured with real Brave on macOS, see the TRDD): the
 * browser is spawned detached with piped stdout/stderr, its helpers inherit both
 * pipes, and after a graceful close a helper that outlives the main process
 * (reparented to launchd) keeps the two pipes open, so node's event loop never
 * empties. Puppeteer kills the process group only when the main process has NOT
 * exited on its own.
 *
 * WHY a fake browser in a child node process: the hang is a property of the
 * whole process (its event loop never empties), so only a separate process can
 * show it, and a fake main that leaves a grandchild holding its pipes makes it
 * deterministic instead of depending on machine load. The fake is spawned the
 * way @puppeteer/browsers spawns a browser (detached, stdio piped, both streams
 * read line by line), and its main process exits on its own, never through a
 * group kill, as a browser does after Browser.close.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const PUPPETEER_UTILS = path.join(REPO_ROOT, 'lib/puppeteer-utils.cjs');

// A hung driver is killed after this long. Generous: under heavy host load a
// plain node start takes seconds, and a tight limit would flake.
const HANG_LIMIT_MS = 60000;

// Fake browser main process: starts one helper that inherits stdout/stderr,
// records the helper pid, and exits by itself when told to close.
// WHY sleep and not node as the helper: process cleanup tools that kill orphaned
// node processes would close the pipes and hide the hang.
const FAKE_MAIN = `
const { spawn } = require('child_process');
const fs = require('fs');
const helper = spawn('sleep', ['100000'], {
  stdio: ['ignore', 'inherit', 'inherit']
});
helper.unref();
fs.writeFileSync(process.argv[2], String(helper.pid));
process.stdin.on('data', (d) => {
  if (String(d).includes('exit')) process.exit(0);
});
`;

// Driver: replaces puppeteer.launch with the fake, then runs the real launch
// and shutdown helpers of lib/puppeteer-utils.cjs.
const DRIVER = `
const { spawn } = require('child_process');
const readline = require('readline');
const fs = require('fs');
const path = require('path');
const [utilsPath, fakeMain, pidFile, mode] = process.argv.slice(2);
// .default: puppeteer 25+ is ESM-only; the require() namespace is read-only, so the
// fake goes on the PuppeteerNode instance that lib/puppeteer-utils.cjs calls.
const puppeteer = require(require.resolve('puppeteer', { paths: [path.dirname(utilsPath)] })).default;
puppeteer.launch = async () => {
  const child = spawn(process.execPath, [fakeMain, pidFile], {
    detached: process.platform !== 'win32',
    stdio: ['pipe', 'pipe', 'pipe']
  });
  readline.createInterface(child.stdout).on('line', () => {});
  readline.createInterface(child.stderr).on('line', () => {});
  const exited = new Promise((resolve) => child.once('exit', resolve));
  while (!fs.existsSync(pidFile) || !fs.readFileSync(pidFile, 'utf8').trim()) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return {
    process: () => child,
    wsEndpoint: () => 'ws://127.0.0.1:1/fake',
    disconnect: async () => {},
    close: async () => {
      child.stdin.end('exit\\n');
      await exited;
    }
  };
};
const utils = require(utilsPath);
(async () => {
  if (mode === 'safeShutdown') {
    await utils.safeShutdown(await utils.launchOrConnect());
  } else {
    await utils.closeBrowserSafely(await utils.launchSecureBrowser());
  }
  fs.writeFileSync(pidFile + '.done', 'ok');
})();
`;

/** @param {number} pid */
function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (/** @type {any} */ error) {
    return error.code === 'EPERM';
  }
}

describe.skipIf(process.platform === 'win32')(
  'launched browser: helpers that outlive the main process (TRDD-NMBE4SZ7)',
  () => {
    /** @type {string} */
    let tmpDir;
    /** @type {number[]} */
    let started = [];

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sbb-orphan-helpers-'));
      fs.writeFileSync(path.join(tmpDir, 'fake-main.cjs'), FAKE_MAIN);
      fs.writeFileSync(path.join(tmpDir, 'driver.cjs'), DRIVER);
      started = [];
    });

    afterEach(() => {
      // Only the processes this test started, never anything else.
      for (const pid of started) {
        if (isAlive(pid)) {
          try {
            process.kill(pid, 'SIGKILL');
          } catch {
            // already gone
          }
        }
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it.each(['safeShutdown', 'closeBrowserSafely'])(
      '%s: node exits and no helper of the browser survives',
      async (mode) => {
        const pidFile = path.join(tmpDir, 'helper.pid');
        const env = {
          ...process.env,
          SVG_BBOX_SKIP_BROWSER_DOWNLOAD: '1',
          SVG_BBOX_BROWSER_PATH: process.execPath
        };
        delete env.SBB_BROWSER_WS;
        delete env.SVG_BBOX_BACKEND;
        delete env.SVG_BBOX_CDP_URL;
        const driver = spawn(
          process.execPath,
          [
            path.join(tmpDir, 'driver.cjs'),
            PUPPETEER_UTILS,
            path.join(tmpDir, 'fake-main.cjs'),
            pidFile,
            mode
          ],
          { env, stdio: ['ignore', 'ignore', 'pipe'] }
        );
        if (driver.pid) started.push(driver.pid);
        let stderr = '';
        driver.stderr.on('data', (d) => (stderr += d));
        /** @type {number | null | 'hang'} */
        const outcome = await new Promise((resolve) => {
          const timer = setTimeout(() => resolve('hang'), HANG_LIMIT_MS);
          driver.once('exit', (code) => {
            clearTimeout(timer);
            resolve(code);
          });
        });
        const helperPid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8')) : 0;
        if (helperPid > 1) started.push(helperPid);

        // One object, so a failure also prints the driver's stderr.
        // shutdownDone: the shutdown finished, so a hang is the event loop, not the shutdown.
        expect({
          helperStarted: helperPid > 1,
          shutdownDone: fs.existsSync(pidFile + '.done'),
          outcome,
          stderr
        }).toEqual({
          helperStarted: true,
          shutdownDone: true,
          outcome: 0,
          stderr
        });
        // The helper was killed, not merely abandoned by a node that exited.
        const deadline = Date.now() + 5000;
        while (isAlive(helperPid) && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        expect(isAlive(helperPid)).toBe(false);
      },
      HANG_LIMIT_MS + 30000
    );
  }
);
