/**
 * The RAM guard of the vitest run (tests/helpers/memory-guard.js).
 *
 * Uses two tiny node processes, never real memory pressure: the cap is set
 * below what any node process needs.
 */

import { describe, it, expect } from 'vitest';
import { spawn } from 'child_process';
import { startMemoryGuard } from '../helpers/memory-guard.js';

/** A node process with one child, both idle for 30 s at most */
const PARENT_SCRIPT = `
  const child = require('child_process').spawn(
    process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'ignore' }
  );
  process.stdout.write(String(child.pid) + '\\n');
  setTimeout(() => {}, 30000);
`;

async function spawnFamily() {
  const parent = spawn(process.execPath, ['-e', PARENT_SCRIPT], {
    stdio: ['ignore', 'pipe', 'ignore']
  });
  const childPid = await new Promise((resolve, reject) => {
    parent.once('error', reject);
    // A parent that dies before printing must fail the test, not hang it
    parent.once('exit', () => reject(new Error('parent exited before printing the child pid')));
    parent.stdout.once('data', (data) => resolve(Number(String(data).trim())));
  });
  return { parent, childPid };
}

function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitUntilGone(pid) {
  for (let i = 0; i < 100 && isAlive(pid); i++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return !isAlive(pid);
}

function killQuietly(pid) {
  if (isAlive(pid)) {
    process.kill(pid, 'SIGKILL');
  }
}

describe.skipIf(process.platform === 'win32')('memory guard', () => {
  it('kills the whole tree when the cap is passed', async () => {
    const { parent, childPid } = await spawnFamily();
    let guard;
    try {
      const usedMb = await new Promise((resolve) => {
        guard = startMemoryGuard({
          capMb: 1,
          rootPid: parent.pid,
          intervalMs: 50,
          onExceed: (used, killTree) => {
            killTree();
            resolve(used);
          }
        });
      });

      expect(usedMb).toBeGreaterThan(1);
      expect(await waitUntilGone(childPid)).toBe(true);
    } finally {
      guard?.stop();
      killQuietly(childPid);
      parent.kill('SIGKILL');
    }
  });

  it('kills on stop a process that was orphaned during the run', async () => {
    const { parent, childPid } = await spawnFamily();
    const guard = startMemoryGuard({ capMb: 1_000_000, rootPid: parent.pid, intervalMs: 50 });
    try {
      // Let at least one sample see the child, then orphan it
      await new Promise((resolve) => setTimeout(resolve, 1000));
      parent.kill('SIGKILL');
      await waitUntilGone(parent.pid);
      expect(isAlive(childPid)).toBe(true);

      const { peakMb } = guard.stop();

      expect(peakMb).toBeGreaterThan(1);
      expect(await waitUntilGone(childPid)).toBe(true);
    } finally {
      guard.stop();
      killQuietly(childPid);
      parent.kill('SIGKILL');
    }
  });
});
