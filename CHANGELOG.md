# Changelog

## v2.0.0 — 2026-12-22

- **OpenCode V2 support** — ported to the V2 plugin API (`@opencode/plugin`, `Plugin.define` with `setup(ctx)`). V1 plugin implementations do not run in OpenCode V2; this release replaces the V1 implementation entirely.
- **New entrypoint** — `index.ts` now default-exports `Plugin.define({ id: "session-store", setup(ctx) })` instead of the V1 `{ id, server }` object.
- **Event subscription** — the V1 `event` hook is replaced by `ctx.event.subscribe()` with an `AbortController` cleanup returned from `setup()`.
- **Tool hook** — `"tool.execute.after"` is now `ctx.tool.hook("execute.after", ...)`.
- **Full-transcript fetch via HTTP (B2)** — V2 plugins cannot read the full session transcript through the plugin API (`ctx.session.context()` only returns messages since the last compaction). The plugin now discovers the running server from the service registration file (`~/.local/state/opencode/service.json`, the same file the `opencode` CLI uses) and fetches the full paginated transcript from `GET /api/session/{id}/message` with Basic auth. Falls back to `ctx.session.context()` if the registration file is unavailable.
- **V2 message model** — new types in `src/types.ts` for the V2 `SessionMessageInfo` union (user, assistant, compaction, idle, synthetic, system, shell, skill, agent-switched, model-switched, location-switched). Assistant `content` arrays map to parts: `text` → text, `reasoning` → thinking, `tool` → tool.
- **V2 event names** — `session.compacted` → `session.compaction.ended`, `message.*` → `session.idle` (turn completion), `permission.updated` → `permission.asked`, `session.error` → `session.execution.failed` + message-level errors.
- **New `src/server.ts`** — service registration discovery and paginated HTTP message fetching.
- **Storage format unchanged** — `.opencode/sessions/{sessionID}.json` and `index.json` keep the same shape, so existing stored sessions remain readable.
- **Config change for users** — `opencode.json` key `plugin` → `plugins` (handled automatically by OpenCode V2's config normalization).

## v1.2.1 — 2026-08-05

- Fixed silent session data loss when a session file gets trailing NUL bytes (or stray control characters) appended — `SessionStorage.load()` now strips the corruption before parsing and returns `null` instead of throwing when the file is genuinely unreadable.
- Added self-healing sync — if a session file is missing or unreadable, `syncSession()` rebuilds it from the authoritative `session.messages()` API data instead of failing silently forever.
- Replaced every silent `catch {}` / `.catch(() => {})` with diagnostics logging to `.opencode/sessions/sync-errors.log` (sync failures, unreadable files, event-handler errors, session-info fetch failures). No console output.
- Serialized per-session syncs with a promise-chain mutex so concurrent `syncSession()` calls can no longer interleave read-modify-write cycles (a candidate cause of the file corruption and a source of lost updates).
- Added a startup corruption scan — on load the plugin detects existing NUL-padded session files and logs them, fingerprinting the writer (byte count, trailing NULs, other control chars) for triage.
- New `src/diagnostics.ts` — diagnostics log initializer, corruption detection/cleanup helpers, and `appendDiagnostic()`.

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
