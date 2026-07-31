# Changelog

## v1.2.0 — 2026-07-31

- Added model/provider error capture — assistant turns that fail with an error (e.g. `APIError`) are now saved with the error attached to the turn, even when the reply has no content parts. Previously errored turns with empty parts were silently skipped.
- Added `session.error` event handling — model/provider failures are recorded to a session-level `errors` array on the session file.
- New types `TurnError` and `SessionError` in `src/types.ts`; new `errors` array on `SessionFile`; new `recordError()` in `src/recorder.ts` and `appendError()` in `src/storage.ts`; `updateTurn()` now also persists the turn's error.
- Updated `README.md` with error capture documentation.

## v1.1.0 — 2026-07-30

- Fixed streaming message capture — `syncSession()` no longer saves assistant turns with empty parts mid-stream. New `updateTurn()` in `src/storage.ts` backfills parts once streaming completes. Previously all assistant messages were captured with `parts: []` on first sync and never updated; now they are skipped until content arrives and retroactively filled via subsequent syncs.
- Removed startup `console.log` diagnostic — plugins should not print to stdout on load.
- Added `AGENTS.md` documenting project conventions (newest-first ordering, code style, plan/build mode workflow).
- Removed task numbering (`#N`) from `TODO.md`; items marked `[-]` are obsolete and kept for reference.
- `IndexEntry` now includes nested `subSessions` — child sessions appear inside their parent in `index.json` for tree visibility.
- Added `index.json` manifest in `.opencode/sessions/` — auto-synced on every create/save; `listSessions()` falls back to directory scan when missing.
- Updated `README.md` to document `{sessionID}.json` naming and the new `index.json` manifest.
- New types `IndexEntry` and `SessionIndex` in `src/types.ts`; new methods `loadIndex()`, `saveIndex()`, `updateIndex()` in `src/storage.ts`.

## v1.0.1 — 2026-07-29

- Removed unused `delete()` method from `SessionStorage` to prevent accidental removal of session files when sessions are closed in TUI.
- Fixed message persistence mismatch — `create()` wrote timestamp-based filenames while `load()`/`save()` expected `{sessionID}.json`; all operations now consistently use `{sessionID}.json`.

## v1.0.0 — 2026-07-29

- Initial release of `opencode-session-store`.
- Server-only OpenCode plugin that persists all session data to `.opencode/sessions/{sessionID}.json`.
- Captures user prompts, assistant replies, tool calls & results, sub-agent tasks, file attachments, permission dialogs, compaction markers, and sub-agent hierarchy.
- Part types recorded: `text`, `thinking`, `tool`, `file`, `subtask`.
- Permission events recorded: `asked` and `replied` with command, question, and allow/deny response.
- Debounced sync (500ms) on `session.updated`, `message.*`, and `tool.execute.after` events; full sync on `session.compacted`.
- Sub-agent sessions stored as separate files linked via `parentId` / `subSessions`.
