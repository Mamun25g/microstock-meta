'use strict';
/* Watch Folder (v0.7.0): new supported files dropped into a chosen folder
 * are reported (debounced, size-stable) so the renderer can add + generate
 * them. Output subfolders (embedded/, CSV/, backup-originals/) are ignored
 * so embedded copies never re-trigger generation. */
const fs = require('fs');
const path = require('path');
const core = require('./core');

function createWatcher(folder, onFiles, opts) {
  const o = opts || {};
  const debounceMs = o.debounceMs == null ? 900 : o.debounceMs;
  const seen = new Map(); // path -> size:mtimeMs already reported
  let pending = new Set();
  let timer = null;
  let watcher = null;
  let closed = false;

  function schedule(filePath) {
    if (closed || !filePath || !core.isWatchablePath(filePath)) return;
    pending.add(String(filePath));
    clearTimeout(timer);
    timer = setTimeout(flush, debounceMs);
  }
  function flush() {
    if (closed) return;
    const ready = [];
    const retry = [];
    for (const p of pending) {
      let stat;
      try { stat = fs.statSync(p); } catch (_) { continue; }
      if (!stat.isFile() || stat.size === 0) { retry.push(p); continue; }
      const stamp = stat.size + ':' + Math.round(stat.mtimeMs);
      if (seen.get(p) === stamp) continue; // already reported this version
      // File may still be copying: require the size to be stable.
      if (o._sizes && o._sizes.get(p) !== stat.size) { o._sizes.set(p, stat.size); retry.push(p); continue; }
      seen.set(p, stamp);
      ready.push(p);
    }
    pending = new Set(retry);
    if (retry.length) { clearTimeout(timer); timer = setTimeout(flush, debounceMs); }
    if (ready.length && onFiles) onFiles(ready.sort());
  }
  o._sizes = new Map();

  try {
    watcher = fs.watch(folder, { recursive: true }, (_event, filename) => {
      if (filename) schedule(path.join(folder, String(filename)));
    });
  } catch (_) {
    try {
      watcher = fs.watch(folder, (_event, filename) => {
        if (filename) schedule(path.join(folder, String(filename)));
      });
    } catch (_) { watcher = null; }
  }
  if (watcher && watcher.on) watcher.on('error', () => {});

  return {
    folder,
    active: !!watcher,
    /* Test/manual hook: pretend a file appeared. */
    notify: schedule,
    close() {
      closed = true;
      clearTimeout(timer);
      if (watcher) { try { watcher.close(); } catch (_) {} }
    }
  };
}

module.exports = { createWatcher };
