# Changelog

## v1.1.0 — 2026-07-29

- Added `index.json` manifest in `.opencode/sessions/` to track sessions
  chronologically — entries are auto-synced on every create/save.
  New types `IndexEntry` and `SessionIndex` in `src/types.ts`; new methods
  `loadIndex()`, `saveIndex()`, `updateIndex()` in `src/storage.ts`.

- Updated `listSessions()` to read from `index.json` with a directory-scan
  fallback when the index is missing or empty.

- Updated `README.md` to document `{sessionID}.json` file naming and the new
  `index.json` manifest.

## v1.0.1 — 2026-07-29

- Removed unused `delete()` method from `SessionStorage` to prevent accidental
  removal of session files. Session files are permanent records — closing a
  session in TUI must never delete the file on disk.

- Fixed messages not being persisted to session files. The `create()` method
  saved files with a timestamp-based name (`YYYYMMDD_HHmmss.json`) while
  `load()` and `save()` looked for `{sessionID}.json` — a mismatch that caused
  all message syncs to silently no-op. Now all operations consistently use
  `{sessionID}.json`.

## v1.0.0 — 2026-07-29

- Initial release of `opencode-session-store`.

- Server-only OpenCode plugin that persists all session data to
  `.opencode/sessions/{sessionID}.json` as structured JSON.

- Captures user prompts, assistant replies, tool calls & results,
  sub-agent tasks, file attachments, permission dialogs, compaction markers,
  and sub-agent hierarchy — all via OpenCode event hooks.

- Part types recorded: `text`, `thinking`, `tool`, `file`, `subtask`.

- Permission events recorded: `asked` and `replied` with command, question,
  and allow/deny response.

- Debounced sync (500ms) on `session.updated`, `message.*`, and
  `tool.execute.after` events; full sync on `session.compacted`.

- Sub-agent sessions stored as separate files linked via `parentId` / `subSessions`.
