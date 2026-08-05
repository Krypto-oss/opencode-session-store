import type { Plugin } from "@opencode-ai/plugin";
import { SessionStorage } from "./storage";
import { MessageRecorder } from "./recorder";
import { initDiagnostics, appendDiagnostic } from "./diagnostics";

function sessionId(event: { type: string; properties: Record<string, unknown> }): string | undefined {
  const p = event.properties;
  if (p.sessionID) return p.sessionID as string;
  const info = p.info as Record<string, unknown> | undefined;
  if (info?.id) return info.id as string;
  return undefined;
}

function sessionInfo(event: { type: string; properties: Record<string, unknown> }) {
  const info = event.properties.info as Record<string, unknown> | undefined;
  const time = info?.time as Record<string, unknown> | undefined;
  return {
    title: (info?.title as string) ?? "",
    parentId: (info?.parentID as string | undefined) ?? null,
    time: time ? { created: time.created as number, updated: time.updated as number } : undefined,
  };
}

export const SessionStorePlugin: Plugin = async ({ client, directory }) => {
  initDiagnostics(directory);
  const storage = new SessionStorage(directory);
  const recorder = new MessageRecorder(client as never, storage);

  await storage.ensureDir();
  void storage.scanForCorruption().catch((err) => appendDiagnostic(`scanForCorruption failed: ${String(err)}`));

  const syncTimers = new Map<string, ReturnType<typeof setTimeout>>();

  function scheduleSync(sessionId: string, immediate = false): void {
    if (!sessionId) return;
    const existing = syncTimers.get(sessionId);
    if (immediate) {
      if (existing) clearTimeout(existing);
      syncTimers.delete(sessionId);
      recorder.syncSession(sessionId).catch((err) => appendDiagnostic(`sync failed for ${sessionId}: ${String(err)}`));
      return;
    }
    if (existing) return;
    const timer = setTimeout(() => {
      syncTimers.delete(sessionId);
      recorder.syncSession(sessionId).catch((err) => appendDiagnostic(`sync failed for ${sessionId}: ${String(err)}`));
    }, 500);
    syncTimers.set(sessionId, timer);
  }

  return {
    event: async ({ event }) => {
      try {
        const id = sessionId(event);
        if (!id) return;

        switch (event.type) {
          case "session.created":
            await recorder.createSession(id, sessionInfo(event));
            break;

          case "session.updated":
          case "message.updated":
          case "message.part.updated":
          case "message.removed":
            scheduleSync(id);
            break;

          case "session.deleted":
            await recorder.syncSession(id);
            break;

          case "session.compacted":
            await recorder.markCompaction(id);
            await recorder.syncSession(id);
            break;

          case "permission.updated": {
            const p = event.properties as Record<string, unknown>;
            const pattern = p.pattern;
            await recorder.recordPermission(id, {
              type: "asked",
              timestamp: new Date().toISOString(),
              permission: (p.type as string) ?? "",
              command: Array.isArray(pattern) ? (pattern as string[]).join(" ") : (pattern as string) ?? "",
              question: (p.title as string) ?? "",
            });
            break;
          }

          case "permission.replied": {
            const p = event.properties as Record<string, unknown>;
            await recorder.recordPermission(id, {
              type: "replied",
              timestamp: new Date().toISOString(),
              permission: "",
              allowed: (p.response as string) === "allow",
            });
            break;
          }

          case "session.error": {
            const p = event.properties as Record<string, unknown>;
            const err = p.error as
              | { name?: string; message?: string; data?: { message?: string; statusCode?: number } }
              | undefined;
            if (err?.message || err?.data?.message) {
              await recorder.recordError(id, {
                timestamp: new Date().toISOString(),
                name: err.name ?? "Error",
                message: err.data?.message ?? err.message ?? "",
                statusCode: err.data?.statusCode,
                sessionID: id,
              });
            }
            break;
          }
        }
      } catch (err) {
        await appendDiagnostic(`event handler failed for ${event.type}: ${String(err)}`);
      }
    },

    "tool.execute.after": async (input) => {
      if (input.sessionID) {
        scheduleSync(input.sessionID);
      }
    },
  };
};
