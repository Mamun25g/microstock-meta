# Microstock Meta v0.6.0

Windows desktop app (Electron) that generates microstock metadata
(title, description, category, relevance-ordered keywords) from design previews.
Engine: **Gemini only** (user's own API key; parallel requests + RPM pacing, 429 backoff).
Local AI / Hybrid mode was removed in v0.3.0. Category is never embedded in images —
it lives only in the CSV exports.
**v0.2.0 added metadata embedding**: title/description/keywords are written
inside the image files (XMP dc:title/description/subject + IPTC
ObjectName/Caption-Abstract/Keywords + EXIF XP fields, via bundled ExifTool),
so Windows Explorer Properties > Details shows them and agencies
(Adobe/Shutterstock/Freepik/Alamy) read them on upload. Default writes to
copies in an `embedded/` folder; overwrite-originals is opt-in with backup.

User guide (Bengali): `README-BN.md`

## Develop
```bash
npm install
npm test          # unit + mock-provider tests (node --test)
npm start         # run locally
npm run pack:win  # Windows x64 zip in dist/ (works from Linux, no Wine needed for zip target)
```
On Windows, `build-windows.bat` does install + test + package in one click.

## Layout
- `src/main.js` — Electron main: settings (API key via safeStorage/DPAPI), file dialogs, IPC
- `src/preload.js` — contextBridge API
- `src/lib/core.js` — prompt building, JSON cleanup, keyword rules, agency CSV, batch queue (pacing/pause/stop)
- `src/lib/providers.js` — Gemini HTTP call (injectable fetch for tests)
- `src/lib/embed.js` — ExifTool embedding (copy/overwrite/backup, collision-safe)
- `test/embed.test.js` — embed + read-back tests on real JPG/PNG samples
- `src/renderer/` — UI (batch table, settings, progress)
- `test/core.test.js` — mock Gemini, 429 backoff, malformed JSON retry, CSV escaping, old-settings migration
- `test/embed.test.js` — embed + read-back (JPG/PNG, original untouched, collision, overwrite+backup, SVG skip, no category tags / clearing pre-existing category)

## Notes
- No API key is embedded; the user pastes their own free Gemini key in Settings.
- Default Gemini model `gemini-3.5-flash-lite` (editable in Settings).
- Images are resized to max 1024px JPEG in the renderer before sending to Gemini.

## ExifTool packaging note
Embedding uses `exiftool-vendored`. On Windows the binary comes from the
`exiftool-vendored.exe` package; electron-builder `asarUnpack`s it so
`resources/app.asar.unpacked/node_modules/exiftool-vendored.exe/bin/exiftool.exe`
is executable. When building on Linux, npm skips the win32-only package, so
fetch it once before `npm run pack:win`:
```bash
cd /tmp && npm pack exiftool-vendored.exe@13.65.0
mkdir -p node_modules/exiftool-vendored.exe
tar xzf /tmp/exiftool-vendored.exe-13.65.0.tgz -C node_modules/exiftool-vendored.exe --strip-components=1
```
(On Windows, plain `npm install` fetches it automatically.)

## Category: CSV only (v0.3.0; card fields removed in v0.4.1)

Category is not embedded in image files. Adobe category (numeric) and
Shutterstock Categories (official names) live only in the CSV exports.
CSV files are never created automatically (v0.5.3): Embed writes no CSV.
On Export, only the marketplaces ticked in Settings -> CSV Export are
written, into a `CSV/` subfolder of the output folder (e.g.
`embedded/CSV/shutterstock.csv`, filenames matching the embedded copies);
apply Shutterstock's via the CSV button on its Submit page.
Pre-existing category tags are cleared from embedded copies.

Speed controls: parallel requests (concurrency 1-5, default 3) and Gemini
requests-per-minute pacing (default 15 = free tier; raise on paid tier).
On 429 the queue backs off and retries, then fails the item with an English
quota message. Quota is per Google project, not per API key — one key is
enough; no multi-key rotation.

## v0.6.0 reliability updates
- Atomic JSON persistence for settings and batch history.
- Gemini requests use bounded timeouts with a readable timeout error.
- SVG files over 10 MB and videos over 512 MB are rejected before loading into memory.

## Auto-update (v0.5.0+)
electron-updater against GitHub Releases `Mamun25g/microstock-meta` (public, releases only).
Release assets per version: `MicrostockMeta-Setup-<version>.exe`, `MicrostockMeta-Setup-<version>.exe.blockmap`, `latest.yml` under tag `v<version>`.
Linux build: `USE_SYSTEM_WINE=true PATH="$PWD/scripts:$PATH" npx electron-builder --win nsis zip --x64 --publish never`
(scripts/wine extracts the NSIS uninstaller with 7za instead of running Wine).

## v0.6.0 Multi-Key Manager
- Unlimited Gemini API key entries with bulk import (one key per line).
- Optional `Project|Key name|API key` import format to group keys by Google Cloud project.
- Round-robin key assignment, one in-flight request per key, and project-group cooldown on HTTP 429.
- API keys are encrypted with Electron safeStorage (Windows DPAPI); saving is refused if OS encryption is unavailable.
- Up to 10 parallel workers. Google project/model quotas still apply; adding keys to one project does not increase its quota.
- Key test/remove controls and per-key session usage counters.
