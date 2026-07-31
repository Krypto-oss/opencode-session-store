# TODO

- [x] Save model/provider error messages — assistant turns keep `error` from `message.error` even with empty parts; `session.error` events are recorded to a session-level `errors` array
- [x] Fix streaming message capture — `syncSession()` now skips assistant turns with empty parts and backfills via `updateTurn()` once content arrives
- [ ] Bootstrap `index.json` for existing sessions — scan `.opencode/sessions/` on first load and generate `index.json` if missing
- [ ] Replace empty `catch {}` blocks with at least minimal warning logging so errors aren't silently swallowed
- [ ] Add a basic smoke test — e.g. a standalone script that exercises `SessionStorage` against a temp directory
- [-] Sub-agent sessions (parentID) — decide storage model: keep separate files linked by parentId/subSessions, nest within parent file, or use subdirectory
- [x] Remove startup `console.log` diagnostic — the plugin no longer prints to stdout on load
- [x] Add `index.json` — maintain a sorted manifest of all sessions so they can be listed chronologically without scanning the directory
- [x] Prevent file deletion on TUI session deletion — remove unused `storage.delete()` method so session files can never be removed by accident
- [x] Save files as `{sessionID}.json` — fix `create()` to write to `this.filePath(info.id)` instead of `timestampPath`, remove unused `timestampPath()` function
