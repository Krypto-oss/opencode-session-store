import { Plugin } from "@opencode/plugin";
import { SessionStorage } from "./storage";
import { MessageRecorder } from "./recorder";
import type { SessionInfo, SessionMessageInfo, StructuredError } from "./types";
import { initDiagnostics, appendDiagnostic } from "./diagnostics";
import { discoverServer, fetchAllMessages, type ServerRegistration } from "./server";

interface V2SessionInfo {
  id: string;
  title?: string;
  parentID?: string;
  time: { created: number; updated: number };
}

function toSessionInfo(s: V2SessionInfo): SessionInfo {
  return {
    id: s.id,
    title: s.title ?? "",
    createdAt: new Date(s.time.created).toISOString(),
    updatedAt: new Date(s.time.updated).toISOString(),
    parentId: s.parentID ?? null,
  };
}

function errorToSessionError(sessionID: string, err: StructuredError): {
  timestamp: string;
  name: string;
  message: string;
  statusCode?: number;
  sessionID: string;
} {
  return {
    timestamp: new Date().toISOString(),
    name: err.type,
    message: err.message,
    statusCode: err.status,
    sessionID,
  };
}

export default Plugin.define({
  id: "session-store",
  async setup(ctx) {
    const directory = ctx.location.directory;
    initDiagnostics(directory);
    const storage = new SessionStorage(directory);

    await storage.ensureDir();
    void storage.scanForCorruption().catch((err) => appendDiagnostic(`scanForCorruption failed: ${String(err)}`));

    let server: ServerRegistration | null = null;
    let serverChecked = false;

    async function getServer(): Promise<ServerRegistration | null> {
      if (!serverChecked) {
        serverChecked = true;
        server = await discoverServer();
        if (!server) {
          await appendDiagnostic(
            "server registration not found; full-transcript sync disabled. " +
              "Is OpenCode running in service mode? Falling back to ctx.session.context().",
          );
        }
      }
      return server;
    }

    const fetchMessages = async (sessionId: string): Promise<SessionMessageInfo[]> => {
      const srv = await getServer();
      if (srv) {
        return fetchAllMessages<SessionMessageInfo>(srv, sessionId);
      }
      const context = await ctx.session.context({ sessionID: sessionId });
      return context as SessionMessageInfo[];
    };

    const getSession = async (sessionId: string): Promise<SessionInfo | null> => {
      try {
        const s = (await ctx.session.get({ sessionID: sessionId })) as unknown as V2SessionInfo;
        return toSessionInfo(s);
      } catch (err) {
        await appendDiagnostic(`ctx.session.get(${sessionId}) failed: ${String(err)}`);
        return null;
      }
    };

    const recorder = new MessageRecorder(storage, fetchMessages, getSession);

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

    const controller = new AbortController();

    void (async () => {
      try {
        for await (const event of ctx.event.subscribe({
          types: [
            "session.created",
            "session.renamed",
            "session.metadata.updated",
            "session.idle",
            "session.deleted",
            "session.compaction.ended",
            "permission.asked",
            "permission.replied",
            "session.execution.failed",
            "session.execution.succeeded",
            "session.step.ended",
            "session.step.failed",
          ],
          signal: controller.signal,
        })) {
          try {
            const data = (event as { data?: Record<string, unknown> }).data ?? {};
            const id = data.sessionID as string | undefined;
            if (!id) continue;

            switch (event.type) {
              case "session.created": {
                await recorder.createSession(id, {
                  title: data.title as string | undefined,
                  parentId: (data.parentID as string | undefined) ?? null,
                });
                break;
              }

              case "session.renamed":
              case "session.metadata.updated":
                scheduleSync(id);
                break;

              case "session.idle":
                await recorder.syncSession(id);
                break;

              case "session.deleted":
                await recorder.syncSession(id);
                break;

              case "session.compaction.ended":
                await recorder.markCompaction(id);
                await recorder.syncSession(id);
                break;

              case "permission.asked": {
                await recorder.recordPermission(id, {
                  type: "asked",
                  timestamp: new Date().toISOString(),
                  permission: (data.action as string) ?? "",
                  command: Array.isArray(data.resources) ? (data.resources as string[]).join(" ") : undefined,
                  question: (data.message as string | undefined) ?? "",
                });
                break;
              }

              case "permission.replied": {
                await recorder.recordPermission(id, {
                  type: "replied",
                  timestamp: new Date().toISOString(),
                  permission: "",
                  allowed: data.reply === "once" || data.reply === "always",
                });
                break;
              }

              case "session.execution.failed": {
                const err = data.error as StructuredError | undefined;
                if (err?.message) {
                  await recorder.recordError(id, errorToSessionError(id, err));
                }
                await recorder.syncSession(id);
                break;
              }

              case "session.execution.succeeded":
                await recorder.syncSession(id);
                break;

              case "session.step.ended":
              case "session.step.failed":
                scheduleSync(id);
                break;
            }
          } catch (err) {
            await appendDiagnostic(`event handler failed for ${(event as { type: string }).type}: ${String(err)}`);
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          await appendDiagnostic(`event subscription failed: ${String(err)}`);
        }
      }
    })();

    await ctx.tool.hook("execute.after", (event) => {
      if (event.sessionID) {
        scheduleSync(event.sessionID);
      }
    });

    return () => {
      controller.abort();
      for (const timer of syncTimers.values()) clearTimeout(timer);
      syncTimers.clear();
    };
  },
});
