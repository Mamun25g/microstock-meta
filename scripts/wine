#!/bin/bash
# Linux build shim: electron-builder runs the first-pass NSIS installer
# under Wine only to extract the uninstaller it contains. Wine is not
# available/working in this build environment, so extract the embedded
# uninstaller with 7za instead — same file, no execution.
# Usage: USE_SYSTEM_WINE=true PATH="$PWD/scripts:$PATH" npx electron-builder --win nsis
# (this file must be reachable as `wine`; see scripts/wine symlink note in README)
set -e
INSTALLER="$1"
DIR="$(dirname "$INSTALLER")"
BASE="$(basename "$INSTALLER" .exe)"
SEVENZA="$(ls "$HOME"/.cache/electron-builder/7zip@*/7zip-*/bin/7za 2>/dev/null | head -1)"
[ -n "$SEVENZA" ] || SEVENZA="$(command -v 7za || command -v 7z)"
TMP="$(mktemp -d)"
"$SEVENZA" x -y -o"$TMP" "$INSTALLER" >/dev/null
FOUND="$(find "$TMP" -name '*__uninstaller.exe' | head -1)"
[ -n "$FOUND" ] || { echo "wine-shim: uninstaller not found in $INSTALLER" >&2; exit 1; }
cp "$FOUND" "$DIR/${BASE}.__uninstaller.exe"
rm -rf "$TMP"
