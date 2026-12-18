# Muse v0.8.1 Integration Audit

Status: source review in progress; no Muse feature code has been merged into this branch.

Target branch: `mamun/integrate-muse-v0.8.1`
Base: `mamun/multi-key-edition`
Reference: `muse-v0.8.1-reference`

## Non-negotiable compatibility rules

- Preserve the Multi-Key Edition API key ring, round-robin leasing, per-key in-flight limit, project-level cooldown, encrypted key persistence, and up-to-10 worker setting.
- Preserve the existing Mamun app identity, app data directory, settings migration, portable encrypted backup, and current release/update safeguards.
- Muse's single-key model, appId/productName, and updater configuration must not overwrite the Multi-Key Edition equivalents.
- Do not modify `main` or release branches. Do not merge or publish without explicit approval.

## Source-confirmed feature map

| Muse v0.8.1 area | Evidence inspected | Integration direction |
|---|---|---|
| Account client: login, signup, heartbeat, logout, usage | `app/src/lib/auth.js` | Add as an isolated account module; do not route Gemini requests through the account server. |
| Account UI and IPC | `app/src/main.js`, `app/src/preload.js`; renderer review is partial | Port UI and IPC only after reconciling with existing Multi-Key IPC and settings. |
| Machine identity, token persistence, offline grace | `app/src/main.js` | Re-implement on top of the existing settings/storage scheme; avoid Muse's weaker secret fallback. |
| Signup, approval, devices, usage, admin APIs | `server/src/app.js` | Separate server package; security hardening required before deployment. |
| PostgreSQL pool and schema setup | `server/src/db.js`, `server/src/app.js` | Port server independently and validate migrations against real PostgreSQL. |
| Muse app feature additions (Watch Folder, upload packs, reverse prompt, etc.) | Muse app tree and v0.8.1 changelog in `app/src/lib/core.js` | Feature-by-feature diff and tests required; do not replace the existing Multi-Key core wholesale. |

## Confirmed compatibility conflicts

1. Muse `app/package.json` uses appId `com.mamun.microstockmeta` and productName `Microstock Meta`; Multi-Key Edition uses `com.mamun.microstockmeta.by.mamun` and `Microstock Meta by Mamun`. Keep the Multi-Key identity so existing user data remains in the expected app-data location.
2. Muse's documented/default core uses concurrency 1–5 and one Gemini API key. Multi-Key Edition uses concurrency up to 10 and a project-aware multi-key manager. The Muse values and single-key persistence must not replace these.
3. Muse's account secret helper stores Base64 plaintext when Electron safeStorage is unavailable. Multi-Key Edition refuses to persist Gemini API keys without OS-backed encryption. Account tokens must use the stronger Multi-Key storage policy too; never copy the Base64 fallback.
4. Muse updater configuration targets the same GitHub repository/release channel. It must not be copied without an explicit channel/versioning plan because it could collide with the existing updater/release workflow.
5. Muse core's `accountServerUrl` comment and implementation need a careful default-server/empty-URL review before porting; account login must remain optional until a production server is configured.

## Server security blockers found in source

- `server/src/server.js` falls back to the hard-coded JWT secret `dev-only-insecure-secret-change-me` when `JWT_SECRET` is absent. Production startup must fail closed instead.
- `server/src/app.js` enables unrestricted `cors()`; production origins need an explicit allowlist.
- Signup accepts passwords as short as 6 characters. A stronger password policy and abuse controls are needed.
- No signup/login rate limiter was visible in the inspected route sections; verify the full middleware/deployment path and add throttling before public deployment.
- The server has not been deployed or tested end-to-end against production Supabase/Render in the evidence reviewed so far.

## Verification status

- Source files reviewed: Multi-Key API key manager, portable backup, main process, core defaults; Muse auth client, core defaults/changelog, main process, preload, server app, server startup, database pool, and package manifests.
- Not yet completed: exhaustive file-by-file feature matrix, renderer login/signup event wiring review, all test execution, Windows build, live server integration, and real marketplace validation.
- Test counts mentioned in project documentation are not treated as verified until CI logs or test execution are inspected.

## Next implementation sequence

1. Finish the file-level feature matrix and inspect all changed Muse modules against their Multi-Key counterparts.
2. Add the account server as a separate package with production-safe configuration, CORS allowlist, rate limiting, and tests.
3. Port account client/IPC/UI without changing the Gemini key ring or app identity.
4. Port remaining Muse features incrementally, with tests for each module.
5. Run app and server tests, Windows packaging, and a clean-install/upgrade data-preservation check.
6. Report the exact diff and CI results for review; do not merge or publish without approval.
