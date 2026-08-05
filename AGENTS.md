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

- Entry point: `index.ts` exports `{ id: "session-store", server: SessionStorePlugin }`.
- `src/plugin.ts` — event handler wiring, debounced sync logic.
- `src/storage.ts` — file I/O for session JSON files and `index.json`.
- `src/recorder.ts` — bridges OpenCode API and storage (message fetching, diffing).
- `src/types.ts` — all TypeScript interfaces.
- `src/diagnostics.ts` — diagnostics log (`appendDiagnostic()`), corruption detection and JSON cleanup helpers.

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
