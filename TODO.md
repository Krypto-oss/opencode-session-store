# TODO

- [ ] #3 Sub-agent sessions (parentID) — decide storage model: keep separate files linked by parentId/subSessions, nest within parent file, or use subdirectory
- [x] #2 Prevent file deletion on TUI session deletion — remove unused `storage.delete()` method so session files can never be removed by accident
- [x] #1 Save files as `{sessionID}.json` — fix `create()` in `src/storage.ts` to write to `this.filePath(info.id)` instead of `timestampPath`, then remove unused `timestampPath()` function and rename existing session files
