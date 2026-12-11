/**
 * chrome-pool must refuse a non-loopback SBB_BROWSER_WS host unless
 * --cdp-allow-remote was typed (TRDD-HYW6HHP5), the same rule as launchOrConnect.
 *
 * WHY a child process: requiring lib/chrome-pool.cjs installs SIGINT, SIGTERM,
 * beforeExit and uncaughtException handlers and starts a guardian interval, which
 * must not leak into the vitest worker. The child exits explicitly.
 */

import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const POOL = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../lib/chrome-pool.cjs'
);

// Prints RESULT:<error message> (or RESULT:connected) for one acquireBrowser call.
// argv[2] = 'typed' first records a typed --cdp-allow-remote, the way a CLI does.
const SCRIPT = [
  "if (process.argv[2] === 'typed') {",
  "  require(process.argv[3]).consumeBackendFlags(['--cdp-allow-remote']);",
  '}',
  'const pool = require(process.argv[1]);',
  'pool.acquireBrowser(5000).then(',
  "  () => { console.log('RESULT:connected'); process.exit(0); },",
  "  (e) => { console.log('RESULT:' + e.message); process.exit(0); }",
  ');'
].join('\n');

const BACKEND = path.join(path.dirname(POOL), 'browser-backend.cjs');

/** @param {string} ws @param {boolean} [typedAllowRemote] */
function acquireWith(ws, typedAllowRemote = false) {
  const env = { ...process.env, SBB_BROWSER_WS: ws };
  delete env.SVG_BBOX_POOL_VERBOSE;
  const extra = typedAllowRemote ? ['typed', BACKEND] : [];
  return spawnSync(process.execPath, ['-e', SCRIPT, POOL, ...extra], {
    env,
    encoding: 'utf8',
    timeout: 60000
  });
}

describe('chrome-pool SBB_BROWSER_WS host check', () => {
  it('refuses a non-loopback host without --cdp-allow-remote', () => {
    // 198.51.100.7 is TEST-NET-2: never a real host, and never contacted here.
    const result = acquireWith('ws://198.51.100.7:9222/devtools/browser/x');

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('RESULT:Refusing non-loopback host "198.51.100.7"');
  });

  it('lets a loopback host through to the connect attempt', () => {
    // Port 1 has no DevTools server, so the connect itself fails, not the host check.
    const result = acquireWith('ws://127.0.0.1:1/devtools/browser/x');

    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/RESULT:.*ECONNREFUSED/);
    expect(result.stdout).not.toContain('Refusing non-loopback host');
  });

  it('lets a non-loopback host through when --cdp-allow-remote was typed', () => {
    // .invalid never resolves (RFC 2606), so the connect fails fast on DNS.
    const result = acquireWith('ws://sbb-test.invalid:9222/devtools/browser/x', true);

    expect(result.status).toBe(0);
    expect(result.stderr).toContain('connecting to remote host "sbb-test.invalid"');
    expect(result.stdout).toContain('RESULT:');
    expect(result.stdout).not.toContain('Refusing non-loopback host');
  });
});
