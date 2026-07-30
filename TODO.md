# TODO

- [x] #4 Add `index.json` — maintain a sorted manifest of all sessions so they can be listed chronologically without scanning the directory
  - `src/types.ts`: add `IndexEntry` and `SessionIndex` interfaces
  - `src/storage.ts`: add `indexPath`, `loadIndex()`, `saveIndex()`, `updateIndex()` methods
  - Integrate `updateIndex()` into `create()`, `save()`, `markCompaction()`
  - Update `listSessions()` to read from `index.json` with directory-scan fallback
- [-] #3 Sub-agent sessions (parentID) — decide storage model: keep separate files linked by parentId/subSessions, nest within parent file, or use subdirectory
- [x] #2 Prevent file deletion on TUI session deletion — remove unused `storage.delete()` method so session files can never be removed by accident
- [x] #1 Save files as `{sessionID}.json` — fix `create()` in `src/storage.ts` to write to `this.filePath(info.id)` instead of `timestampPath`, then remove unused `timestampPath()` function and rename existing session files
