'use strict';
/* Auto-update helpers (pure, testable). The actual update engine is
 * electron-updater against GitHub Releases (Mamun25g/microstock-meta). */

const UPDATE_OWNER = 'Mamun25g';
const UPDATE_REPO = 'microstock-meta';

/* Turn raw electron-updater / network errors into short, friendly English.
 * Never leak stack traces or raw HTTP dumps into the UI. */
function friendlyUpdateError(err) {
  const msg = String((err && err.message) || err || '');
  if (/404|not found|no published versions|cannot find.*latest|ERR_UPDATER_CHANNEL_FILE_NOT_FOUND/i.test(msg)) {
    return 'No update release found yet. Please try again later.';
  }
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network|offline|socket/i.test(msg)) {
    return 'Could not reach the update server. Check your internet connection and try again.';
  }
  if (/403|rate limit/i.test(msg)) {
    return 'The update server is busy right now. Please try again in a few minutes.';
  }
  if (/checksum|sha512|integrity/i.test(msg)) {
    return 'The downloaded update did not pass its safety check, so it was not installed. Please try again.';
  }
  return 'Update check failed. Please try again later.';
}

/* Auto-update only works in the installed (NSIS) build on Windows.
 * Portable zip / dev runs get a clear explanation instead of an error. */
function updateSupport({ isPackaged, platform, isPortable }) {
  if (!isPackaged) return { supported: false, reason: 'Updates are available in the installed version of Microstock Meta.' };
  if (platform !== 'win32') return { supported: false, reason: 'Auto-update is available on Windows only.' };
  if (isPortable) return { supported: false, reason: 'This is the portable version. Install Microstock Meta with the Setup file to get auto-updates.' };
  return { supported: false, reason: 'Automatic updates will be enabled when the separate Microstock Meta by Mamun release channel is published.' };
}

function formatBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return v + ' B';
  if (v < 1024 * 1024) return (v / 1024).toFixed(0) + ' KB';
  return (v / (1024 * 1024)).toFixed(1) + ' MB';
}

/* Banner/button visibility for an update status. Banner stays fully
 * hidden until an update is available/downloading/downloaded and not
 * dismissed; Download only when available; Restart only when downloaded. */
function updateBannerState(status, dismissed) {
  return {
    banner: ['available', 'downloading', 'downloaded'].includes(status) && !dismissed,
    download: status === 'available',
    restart: status === 'downloaded',
    progress: status === 'downloading'
  };
}

module.exports = { UPDATE_OWNER, UPDATE_REPO, friendlyUpdateError, updateSupport, formatBytes, updateBannerState };
