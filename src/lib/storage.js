'use strict';
const fs = require('fs');
const path = require('path');

/* Write beside the destination, then atomically replace it. This prevents a
 * crash or power loss from leaving settings/history as truncated JSON. */
function writeFileAtomic(filePath, data, options) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tempPath = path.join(dir, '.' + path.basename(filePath) + '.' + process.pid + '.' + Date.now() + '.tmp');
  let fd;
  try {
    fd = fs.openSync(tempPath, 'wx', options && options.mode ? options.mode : 0o600);
    fs.writeFileSync(fd, data, options && options.encoding ? options.encoding : undefined);
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = undefined;
    fs.renameSync(tempPath, filePath);
  } catch (err) {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch (_) {} }
    try { fs.unlinkSync(tempPath); } catch (_) {}
    throw err;
  }
}
function writeJsonAtomic(filePath, value) {
  writeFileAtomic(filePath, JSON.stringify(value, null, 2), { encoding: 'utf8', mode: 0o600 });
}
module.exports = { writeFileAtomic, writeJsonAtomic };
