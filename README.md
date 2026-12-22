# opencode-session-store

Persist all OpenCode session data to `.opencode/sessions/` as structured JSON files.

Captures every message, tool call, sub-agent interaction, permission prompt, and model error — so nothing is lost when sessions are compacted or the context window fills up.

> **OpenCode V2 only.** This is the V2 port of the plugin (v2.0.0+). V1 plugin implementations do not run in OpenCode V2. For the V1 version, see the v1.x releases.

## Installation

OpenCode V2 loads plugins per project **Location**. A plugin enabled globally activates independently in every project, and this plugin stores session data in each project's own `.opencode/sessions/` directory — so one global install covers all your projects.

### Option 1: Global auto-discovery (recommended)

Place the plugin in the global config directory. OpenCode auto-discovers `.ts`/`.js` files and package directories there — no `opencode.json` entry needed:

```sh
git clone https://github.com/Krypto-oss/opencode-session-store ~/.config/opencode/plugins/opencode-session-store
cd ~/.config/opencode/plugins/opencode-session-store
bun install && bun run build
```

Restart OpenCode. The plugin loads in every project and stores to `<project>/.opencode/sessions/`.

### Option 2: Global config entry

Add an absolute path to the global config:

```jsonc title="~/.config/opencode/opencode.jsonc"
{
  "plugins": ["/absolute/path/to/opencode-session-store"]
}
```

### Option 3: npm package (once published)

```sh
opencode plugin add opencode-session-store
opencode plugin list
```

### Option 4: Project-local

For a single project only, place the plugin in the project's `.opencode/plugins/` directory (auto-discovered), or add it to the project's `.opencode/opencode.json`:

```json
{
  "plugins": ["opencode-session-store"]
}
```

### Storage location

Session data is always stored in the **project's** `.opencode/sessions/` directory (the directory of the Location the plugin instance loaded for), regardless of whether the plugin was enabled globally or locally. Each project gets its own independent session files and `index.json`.

### How transcript fetching works in V2

OpenCode V2 plugins cannot read the full session transcript through the plugin API — `ctx.session.context()` only returns messages since the last compaction. This plugin works around that by:

1. Reading the service registration file at `~/.local/state/opencode/service.json` (the same file the `opencode` CLI uses) to discover the running server's URL and password.
2. Fetching the full paginated transcript from `GET /api/session/{id}/message` with HTTP Basic auth.

If the registration file is unavailable (e.g. non-service mode), the plugin falls back to `ctx.session.context()` and logs a diagnostic — sessions that have been compacted will only capture post-compaction messages in that case.

## What It Captures

| Data | Source |
|---|---|
| User prompts | `client.session.messages()` — diff-fetched on every event |
| Assistant replies | same — `role: "assistant"` with text + reasoning + tool parts |
| Tool calls & results | `type: "tool"` parts with input/output/error state |
| Sub-agent tasks | `type: "subtask"` parts with agent name and prompt |
| File attachments | `type: "file"` parts (images, documents, etc.) |
| Permission dialogs | `permission.updated` / `permission.replied` events |
| Model/provider errors | `message.error` on turns + `session.error` events |
| Compaction markers | `session.compacted` event — timestamp logged |
| Sub-agent hierarchy | `session.created` with `parentID` — parent→child links stored |

## Storage Format

One file per session in `.opencode/sessions/{sessionID}.json`:

```json
{
  "_id": "ses_abc123",
  "title": "Fix auth bug",
  "startedAt": "2026-07-29T10:28:32.000Z",
  "updatedAt": "2026-07-29T10:46:36.000Z",
  "compactedAt": null,
  "parentId": null,
  "subSessions": ["ses_child456"],
  "turns": [
    {
      "role": "user",
      "messageId": "msg_user_1",
      "timestamp": "2026-07-29T10:28:32.000Z",
      "parts": [{ "type": "text", "text": "Fix the auth bug in login.ts" }]
    },
    {
      "role": "assistant",
      "messageId": "msg_asst_1",
      "timestamp": "2026-07-29T10:28:35.000Z",
      "parts": [
        { "type": "thinking", "text": "Let me look at the login code..." },
        { "type": "text", "text": "I'll read the file first." },
        {
          "type": "tool",
          "toolName": "read",
          "toolInput": { "filePath": "src/login.ts" },
          "toolOutput": "function login...",
          "isError": false
        }
      ]
    },
    {
      "role": "assistant",
      "messageId": "msg_asst_2",
      "timestamp": "2026-07-29T10:28:45.000Z",
      "parts": [
        {
          "type": "subtask",
          "agent": "general",
          "prompt": "Find similar auth patterns",
          "description": "Search codebase for auth patterns"
        }
      ]
    },
    {
      "role": "assistant",
      "messageId": "msg_asst_3",
      "timestamp": "2026-07-29T10:29:00.000Z",
      "parts": [],
      "error": {
        "name": "APIError",
        "message": "The latest version of this model is only available hosted in China and requires explicit opt in",
        "statusCode": 403,
        "isRetryable": false
      }
    }
  ],
  "permissions": [
    {
      "type": "asked",
      "timestamp": "2026-07-29T10:28:50.000Z",
      "permission": "bash",
      "command": "rm -rf /tmp/test",
      "question": "Run this command?"
    },
    {
      "type": "replied",
      "timestamp": "2026-07-29T10:28:51.000Z",
      "permission": "bash",
      "allowed": false
    }
  ],
  "errors": [
    {
      "timestamp": "2026-07-29T10:29:00.000Z",
      "name": "APIError",
      "message": "The latest version of this model is only available hosted in China and requires explicit opt in",
      "statusCode": 403,
      "sessionID": "ses_abc123"
    }
  ]
}
```

## Index File

A manifest of all sessions is kept at `.opencode/sessions/index.json`, sorted by
`startedAt` ascending. This allows listing and ordering sessions chronologically
without scanning the directory or loading every session file.

```json
{
  "sessions": [
    {
      "id": "ses_abc123",
      "title": "Fix auth bug",
      "startedAt": "2026-07-29T10:28:32.000Z",
      "updatedAt": "2026-07-29T10:46:36.000Z",
      "parentId": null
    }
  ]
}
```

The index is kept in sync automatically — entries are added on session creation
and updated whenever session metadata changes.

## How It Works

1. **On `session.created`**: creates the session file with metadata
2. **On `session.idle` / `session.renamed` / `session.metadata.updated`**: schedules a debounced sync (500ms)
3. **On `session.compaction.ended`**: marks compaction timestamp, does a full sync
4. **On `permission.asked` / `permission.replied`**: records permission prompts and user responses
5. **On `ctx.tool.hook("execute.after")`**: triggers a sync to catch new tool results
6. **On `session.execution.failed`**: records model/provider failures to the session-level `errors` array

Each sync fetches the full transcript from `GET /api/session/{id}/message` (paginated, via the service registration file) and diffs against known message IDs, appending only new turns. Assistant turns that fail with an error are kept even when they have no content parts; the error is stored on the turn.

## Events Handled

- `session.created` / `session.renamed` / `session.metadata.updated` / `session.idle` / `session.deleted` / `session.compaction.ended` / `session.execution.failed`
- `permission.asked` / `permission.replied`
- `ctx.tool.hook("execute.after")`

## Robustness

- Session files are parsed leniently: trailing NUL bytes and stray control characters (corruption) are stripped before parsing, so a damaged file does not break the plugin.
- If a session file is missing or unreadable, the next sync rebuilds it from the authoritative `session.messages()` API data instead of failing silently.
- Per-session syncs are serialized so concurrent events cannot interleave read-modify-write cycles.
- On startup the plugin scans existing session files and reports any corruption.

## Diagnostics

Sync failures and detected corruption are written to `.opencode/sessions/sync-errors.log` (one line per event, timestamped). The plugin never prints to stdout.
