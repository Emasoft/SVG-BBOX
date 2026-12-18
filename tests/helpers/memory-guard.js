/**
 * Memory guard for the vitest run.
 *
 * WHY: local test runs once exhausted a developer machine's RAM and made it
 * unresponsive (cause not proven). Worker caps alone do not bound memory: every
 * test can spawn CLI node processes and browsers. The guard samples the whole
 * process tree of the run and kills it when the summed RSS passes the cap.
 *
 * Limits: sampled (a fast allocation can overshoot between two samples), a page
 * shared by several processes is counted in each of them (the sum overstates),
 * and there is no cap on Windows (no `ps`).
 */

import { execFile, execFileSync } from 'child_process';
import fs from 'fs';

/**
 * Parse `ps -A -o pid=,ppid=,rss=,lstart=` output.
 *
 * @param {string} output - ps stdout
 * @returns {{pid: number, ppid: number, rssKb: number, started: string}[]}
 */
export function parsePs(output) {
  const rows = [];
  for (const line of output.split('\n')) {
    const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.+?)\s*$/);
    if (match) {
      rows.push({
        pid: Number(match[1]),
        ppid: Number(match[2]),
        rssKb: Number(match[3]),
        started: match[4]
      });
    }
  }
  return rows;
}

/** POSIX form, accepted by macOS and Linux ps */
const PS_ARGS = ['-A', '-o', 'pid=,ppid=,rss=,lstart='];
/** @type {{encoding: 'utf8', maxBuffer: number}} */
const PS_OPTIONS = { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 };

/**
 * All processes below `rootPid` in a ps listing (the root itself excluded).
 *
 * @param {ReturnType<typeof parsePs>} rows
 * @param {number} rootPid
 * @returns {ReturnType<typeof parsePs>}
 */
export function descendantsOf(rows, rootPid) {
  /** @type {Map<number, ReturnType<typeof parsePs>>} */
  const children = new Map();
  for (const row of rows) {
    const siblings = children.get(row.ppid);
    if (siblings) {
      siblings.push(row);
    } else {
      children.set(row.ppid, [row]);
    }
  }
  const found = [];
  const queue = [rootPid];
  while (queue.length > 0) {
    const parent = /** @type {number} */ (queue.pop());
    for (const child of children.get(parent) || []) {
      found.push(child);
      queue.push(child.pid);
    }
  }
  return found;
}

/**
 * The largest of `pids`, one line each with memory and command, for the kill
 * message and the leftover report. Best effort: it must never stop a kill.
 *
 * @param {Set<number>} pids
 * @returns {string}
 */
function describeProcesses(pids) {
  try {
    const listing = execFileSync('ps', ['-A', '-o', 'pid=,rss=,command='], PS_OPTIONS);
    const found = [];
    for (const line of listing.split('\n')) {
      const match = line.match(/^\s*(\d+)\s+(\d+)\s+(.*)$/);
      if (match && pids.has(Number(match[1]))) {
        const type = match[3].match(/--type=\S+/)?.[0] ?? '';
        found.push({ mb: Math.round(Number(match[2]) / 1024), command: match[3], type });
      }
    }
    return found
      .sort((a, b) => b.mb - a.mb)
      .slice(0, 8)
      .map((p) => `  ${p.mb} MB ${p.type} ${p.command.slice(0, 160)}`)
      .join('\n');
  } catch {
    return '  (ps failed)';
  }
}

/**
 * Start sampling the process tree under `rootPid`.
 *
 * A process seen once stays tracked (pid + start time), so a browser helper
 * whose parent died and that was reparented to init is still counted and
 * killed.
 *
 * @param {object} options
 * @param {number} options.capMb - Summed RSS limit in MB
 * @param {number} [options.rootPid] - Root of the tree (default: this process)
 * @param {number} [options.intervalMs] - Sampling interval
 * @param {(usedMb: number, killTree: () => void) => void} [options.onExceed] -
 *   Called once when the cap is passed. The default kills the tracked
 *   descendants and then this process, so the run fails.
 * @returns {{stop: () => {peakMb: number}}} stop() ends the sampling and kills
 *   tracked processes that were orphaned
 */
export function startMemoryGuard({ capMb, rootPid = process.pid, intervalMs = 1000, onExceed }) {
  if (process.platform === 'win32') {
    console.warn('[memory-guard] no RAM cap on Windows (no ps)');
    return { stop: () => ({ peakMb: 0 }) };
  }

  /** @type {Map<number, string>} pid -> start time, of every descendant seen */
  const tracked = new Map();
  /** @type {ReturnType<typeof parsePs>} */
  let lastRows = [];
  let peakMb = 0;
  let busy = false;
  let warned = false;
  let stopped = false;

  /** @param {number} pid */
  const kill = (pid) => {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // Already gone
    }
  };

  // Lists again before killing: a browser launched since the last sample would
  // otherwise survive this process as an orphan
  const killTree = () => {
    try {
      lastRows = parsePs(execFileSync('ps', PS_ARGS, PS_OPTIONS));
    } catch {
      // Keep the last sample
    }
    for (const row of descendantsOf(lastRows, rootPid)) {
      tracked.set(row.pid, row.started);
    }
    for (const row of lastRows) {
      if (tracked.get(row.pid) === row.started) {
        kill(row.pid);
      }
    }
  };

  const defaultOnExceed = (/** @type {number} */ usedMb) => {
    // writeSync: the message must be out before this process kills itself. A
    // closed stderr throws (EPIPE) and must not skip the kill.
    try {
      fs.writeSync(
        2,
        `\n[memory-guard] test processes use ${usedMb} MB, over the ${capMb} MB cap ` +
          '(SBB_TEST_MEM_MB). Killing the test run. Largest processes:\n' +
          `${describeProcesses(new Set([rootPid, ...tracked.keys()]))}\n`
      );
    } catch {
      // Nobody is reading; kill anyway
    }
    killTree();
    kill(rootPid);
  };

  const sample = () => {
    if (busy || stopped) {
      return;
    }
    busy = true;
    execFile('ps', PS_ARGS, PS_OPTIONS, (error, stdout) => {
      busy = false;
      if (stopped) {
        return;
      }
      if (error) {
        // Keep sampling: one failed listing must not lift the cap for the run
        if (!warned) {
          warned = true;
          console.warn(`[memory-guard] ps failed, cap not checked: ${error.message}`);
        }
        return;
      }
      lastRows = parsePs(stdout);
      for (const row of descendantsOf(lastRows, rootPid)) {
        tracked.set(row.pid, row.started);
      }
      let totalKb = 0;
      for (const row of lastRows) {
        if (row.pid === rootPid || tracked.get(row.pid) === row.started) {
          totalKb += row.rssKb;
        }
      }
      const usedMb = Math.round(totalKb / 1024);
      peakMb = Math.max(peakMb, usedMb);
      if (usedMb > capMb) {
        stopped = true;
        clearInterval(timer);
        (onExceed || defaultOnExceed)(usedMb, killTree);
      }
    });
  };

  const timer = setInterval(sample, intervalMs);
  // Never keep the process alive only to sample it
  timer.unref();

  return {
    stop: () => {
      stopped = true;
      clearInterval(timer);
      // A fresh listing: a browser helper orphaned by browser.close() may not
      // have been reparented yet at the last sample. Only orphans are killed: a
      // process still under this run may be a tool vitest needs to finish.
      try {
        const rows = parsePs(execFileSync('ps', PS_ARGS, PS_OPTIONS));
        const attached = new Set(descendantsOf(rows, rootPid).map((row) => row.pid));
        const orphans = rows
          .filter((row) => !attached.has(row.pid) && tracked.get(row.pid) === row.started)
          .map((row) => row.pid);
        if (orphans.length > 0) {
          // Reported, not only killed: an orphan is a leak in a test or a tool
          console.warn(
            `[memory-guard] killing ${orphans.length} leftover process(es):\n` +
              describeProcesses(new Set(orphans))
          );
          orphans.forEach(kill);
        }
      } catch (error) {
        console.warn('[memory-guard] could not list leftover processes:', error);
      }
      return { peakMb };
    }
  };
}
