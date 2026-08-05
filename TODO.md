# TODO

- [x] Harden session file loading against corruption — `load()` strips trailing NUL bytes and stray control characters before `JSON.parse`; returns `null` (not throwing) when the file is genuinely unreadable
- [x] Self-heal sync — `syncSession()` rebuilds a missing or unreadable session file from `session.messages()` so a corrupted file no longer freezes future writes
- [x] Replace silent `catch {}` blocks — sync failures and corruption detections are logged to `.opencode/sessions/sync-errors.log`
- [x] Serialize per-session syncs — promise-chain mutex prevents concurrent read-modify-write cycles on the same session file
- [x] Corruption scan on startup — detects NUL-padded session files and logs them for writer triage
- [x] Save model/provider error messages — assistant turns keep `error` from `message.error` even with empty parts; `session.error` events are recorded to a session-level `errors` array
- [x] Fix streaming message capture — `syncSession()` now skips assistant turns with empty parts and backfills via `updateTurn()` once content arrives
- [ ] Bootstrap `index.json` for existing sessions — scan `.opencode/sessions/` on first load and generate `index.json` if missing
- [-] Add a basic smoke test — not runnable when installed via OpenCode, so it stays out of the package; verified via `tsc` and ad-hoc scripts
- [-] Sub-agent sessions (parentID) — decide storage model: keep separate files linked by parentId/subSessions, nest within parent file, or use subdirectory
- [x] Remove startup `console.log` diagnostic — the plugin no longer prints to stdout on load
- [x] Add `index.json` — maintain a sorted manifest of all sessions so they can be listed chronologically without scanning the directory
- [x] Prevent file deletion on TUI session deletion — remove unused `storage.delete()` method so session files can never be removed by accident
- [x] Save files as `{sessionID}.json` — fix `create()` to write to `this.filePath(info.id)` instead of `timestampPath`, remove unused `timestampPath()` function
