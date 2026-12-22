# AGENTS.md — Project Conventions

## File Editing Conventions

- **TODO.md**: Newest entries always at the top. No numbered ordering (`#N`). Use `- [ ]` for pending, `- [x]` for completed, `[-]` for obsolete (items marked `[-]` are ignored and kept for historical reference).
- **CHANGELOG.md**: Newest version at the top. One `## vX.Y.Z — YYYY-MM-DD` section per release. List changes as bullet points.
- **AGENTS.md**: This file documents all conventions the agent must follow. Keep it up to date.

## Code Style

- **No debug output**: No `console.log`, `console.error`, `debugger` statements in source code. Startup diagnostics are considered debug output and must be removed.
- **Error handling**: Do not use empty `catch {}` blocks. Always log a warning or handle the error gracefully. Runtime errors that must surface go to `.opencode/sessions/sync-errors.log` via `appendDiagnostic()` from `src/diagnostics.ts` — never to stdout/stderr.
- **TypeScript**: Use strict types from `src/types.ts`. Prefer interfaces over type aliases.
- **Async/await**: Use async/await consistently (no raw `.then()` chains).
- **Naming**: camelCase for variables/methods, PascalCase for classes/interfaces, kebab-case for filenames.

## Build & Test

- **Build**: `npm run build` (runs `tsc`). Always run build after making changes to verify compilation.
- **Test**: No test framework is configured yet. Run `tsc --noEmit` at minimum to type-check.
- **No dev server**: This is a library/plugin, not an application. No `dev` or `start` script.

## Plugin Architecture

- Entry point: `index.ts` re-exports the default from `src/plugin.ts` — `Plugin.define({ id: "session-store", setup(ctx) })` (OpenCode V2 API, `@opencode/plugin`).
- `src/plugin.ts` — V2 `setup(ctx)`, event subscription via `ctx.event.subscribe()`, tool hook via `ctx.tool.hook()`, debounced sync logic, B2 server discovery wiring.
- `src/server.ts` — service registration discovery (`~/.local/state/opencode/service.json`) and paginated HTTP fetch of the full session transcript (`GET /api/session/{id}/message`). This is required because V2 plugins cannot read the full transcript through the plugin API.
- `src/storage.ts` — file I/O for session JSON files and `index.json`.
- `src/recorder.ts` — bridges OpenCode data and storage (message fetching via injected functions, V2 message-to-turn mapping, diffing).
- `src/types.ts` — all TypeScript interfaces, including the V2 `SessionMessageInfo` union.
- `src/diagnostics.ts` — diagnostics log (`appendDiagnostic()`), corruption detection and JSON cleanup helpers.

## V2 Plugin API Notes

- Plugins import from `@opencode/plugin` (not `@opencode-ai/plugin`).
- Entrypoint: `export default Plugin.define({ id, async setup(ctx) { ... } })`. `setup` may return a cleanup function.
- `ctx.location.directory` replaces the V1 `directory` argument.
- Events: `ctx.event.subscribe({ types, signal })` returns an async iterator. Abort via the signal in the cleanup function.
- Tool hooks: `ctx.tool.hook("execute.after", (event) => ...)`; the event carries `sessionID`.
- Session info: `ctx.session.get({ sessionID })` returns V2 `SessionInfo` (`time.created`/`time.updated` are epoch millis, `parentID` is optional).
- The V2 plugin API does NOT expose full session message history. `ctx.session.context()` only returns messages since the last compaction. Full-transcript access requires the HTTP fallback in `src/server.ts`.

## Session Storage

- One JSON file per session: `.opencode/sessions/{sessionID}.json`
- Manifest file: `.opencode/sessions/index.json` (sorted by `startedAt` ascending)
- Session files must never be deleted (TUI session deletion does not remove the file).
- Index is auto-synced on every `create()`, `save()`, `markCompaction()`.
- Falls back to directory scan if `index.json` is missing.

## Operational Mode

- When planning significant changes, start in **plan mode** (read-only) to explore and formulate a plan.
- Present the plan to the user for approval before switching to **build mode**.
- If you need to switch from plan to build mode, explicitly ask the user to switch modes.
- Document this workflow in `AGENTS.md` so future agents follow the same pattern.
