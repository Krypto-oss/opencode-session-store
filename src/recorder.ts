import type { SessionStorage } from "./storage";
import type { Turn, Part, SessionInfo, PermissionEvent, SessionError, TurnError } from "./types";
import { appendDiagnostic } from "./diagnostics";

interface ApiPart {
  id?: string;
  type?: string;
  text?: string;
  tool?: string;
  state?: {
    status?: string;
    input?: Record<string, unknown>;
    output?: string;
    error?: string;
    title?: string;
    time?: { start?: number; end?: number };
    [k: string]: unknown;
  };
  agent?: string;
  prompt?: string;
  description?: string;
  fileName?: string;
  mime?: string;
  [k: string]: unknown;
}

interface ApiMessage {
  info?: {
    id?: string;
    sessionID?: string;
    role?: string;
    time?: { created?: number; completed?: number };
    modelID?: string;
    providerID?: string;
    mode?: string;
    agent?: string;
    summary?: boolean;
    parentID?: string;
    model?: { providerID?: string; modelID?: string };
    error?: {
      name?: string;
      data?: {
        message?: string;
        statusCode?: number;
        isRetryable?: boolean;
        type?: string;
        [k: string]: unknown;
      };
    };
    [k: string]: unknown;
  };
  parts?: ApiPart[];
}

interface ApiClient {
  session: {
    get: (params: { path: { id: string } }) => Promise<{ data?: Record<string, unknown>; error?: unknown }>;
    messages: (params: { path: { id: string } }) => Promise<{ data?: ApiMessage[] }>;
  };
}

export class MessageRecorder {
  private client: ApiClient;
  private storage: SessionStorage;
  private knownIds: Map<string, Set<string>> = new Map();
  private sessionInfoCache: Map<string, SessionInfo> = new Map();
  private syncLocks: Map<string, Promise<void>> = new Map();

  constructor(client: ApiClient, storage: SessionStorage) {
    this.client = client;
    this.storage = storage;
  }

  private toPart(p: ApiPart): Part {
    const t = p.type ?? "text";

    if (t === "text") {
      return { type: "text", text: p.text ?? "" };
    }

    if (t === "reasoning") {
      return { type: "thinking", text: p.text ?? "" };
    }

    if (t === "tool") {
      const s = p.state;
      const completed = s?.status === "completed";
      const errored = s?.status === "error";
      return {
        type: "tool",
        toolName: p.tool ?? "",
        toolInput: s?.input ?? {},
        toolOutput: completed ? (s?.output ?? "") : errored ? (s?.error ?? "") : undefined,
        isError: errored,
      };
    }

    if (t === "file") {
      return { type: "file", fileName: p.fileName, mime: p.mime, text: p.text };
    }

    if (t === "subtask") {
      return { type: "subtask", agent: p.agent, prompt: p.prompt, description: p.description };
    }

    return { type: "text", text: p.text ?? `[${t}]` };
  }

  private toTurnError(e: NonNullable<ApiMessage["info"]>["error"]): TurnError | undefined {
    if (!e?.name && !e?.data?.message) return undefined;
    return {
      name: e.name ?? "Error",
      message: e.data?.message ?? "",
      statusCode: e.data?.statusCode,
      isRetryable: e.data?.isRetryable,
      type: e.data?.type,
    };
  }

  private toTurn(api: ApiMessage): Turn | null {
    if (!api.info?.id || !api.info?.role) return null;

    const parts: Part[] = (api.parts ?? []).map(p => this.toPart(p));

    const created = api.info.time?.created;
    const ts = created ? new Date(created).toISOString() : new Date().toISOString();

    const turn: Turn = {
      role: api.info.role as "user" | "assistant",
      messageId: api.info.id,
      timestamp: ts,
      parts,
    };
    const error = this.toTurnError(api.info.error);
    if (error) turn.error = error;

    return turn;
  }

  async fetchSessionInfo(sessionId: string): Promise<SessionInfo | null> {
    const cached = this.sessionInfoCache.get(sessionId);
    if (cached) return cached;

    try {
      const result = await this.client.session.get({ path: { id: sessionId } });
      const d = result.data;
      if (!d || !d.id) return null;

      const t = d.time as { created?: number; updated?: number } | undefined;
      const info: SessionInfo = {
        id: d.id as string,
        title: (d.title as string) ?? "",
        createdAt: t?.created ? new Date(t.created).toISOString() : new Date().toISOString(),
        updatedAt: t?.updated ? new Date(t.updated).toISOString() : new Date().toISOString(),
        parentId: (d.parentID as string | undefined) ?? null,
      };
      this.sessionInfoCache.set(sessionId, info);
      return info;
    } catch (err) {
      await appendDiagnostic(`fetchSessionInfo(${sessionId}) failed: ${String(err)}`);
      return null;
    }
  }

  async createSession(sessionId: string, extra?: { title?: string; parentId?: string | null; time?: { created?: number; updated?: number } }): Promise<void> {
    if (await this.storage.exists(sessionId)) return;

    const info: SessionInfo = {
      id: sessionId,
      title: extra?.title ?? "",
      createdAt: extra?.time?.created ? new Date(extra.time.created).toISOString() : new Date().toISOString(),
      updatedAt: extra?.time?.updated ? new Date(extra.time.updated).toISOString() : new Date().toISOString(),
      parentId: extra?.parentId ?? null,
    };

    this.sessionInfoCache.set(sessionId, info);
    await this.storage.create(info);
    this.knownIds.set(sessionId, new Set());

    if (info.parentId) {
      const parentInfo = await this.fetchSessionInfo(info.parentId);
      if (parentInfo) {
        if (!(await this.storage.exists(info.parentId))) {
          await this.storage.create(parentInfo);
          this.knownIds.set(info.parentId, new Set());
        }
        await this.storage.addSubSession(info.parentId, sessionId);
      }
    }
  }

  async syncSession(sessionId: string): Promise<void> {
    const prev = this.syncLocks.get(sessionId) ?? Promise.resolve();
    const run = prev.then(async () => {
      try {
        await this.syncSessionInner(sessionId);
      } catch (err) {
        await appendDiagnostic(`syncSession(${sessionId}) failed: ${String(err)}`);
      }
    });
    this.syncLocks.set(sessionId, run);
    run.then(() => {
      if (this.syncLocks.get(sessionId) === run) this.syncLocks.delete(sessionId);
    });
    return run;
  }

  private async syncSessionInner(sessionId: string): Promise<void> {
    const result = await this.client.session.messages({ path: { id: sessionId } });
    const apiMessages = result.data ?? [];

    const file = await this.storage.load(sessionId);
    if (!file) {
      await appendDiagnostic(`rebuilding session file for ${sessionId}: missing or unreadable`);
      await this.rebuildSession(sessionId, apiMessages);
      return;
    }

    const knownIds = new Set(file.turns.map(t => t.messageId));
    this.knownIds.set(sessionId, knownIds);

    const newTurns: Turn[] = [];
    for (const api of apiMessages) {
      const turn = this.toTurn(api);
      if (!turn) continue;

      if (knownIds.has(turn.messageId)) {
        if (turn.parts.length > 0 || turn.error) {
          await this.storage.updateTurn(sessionId, turn.messageId, turn.parts, turn.error);
        }
        continue;
      }

      if (turn.parts.length === 0 && !turn.error) {
        continue;
      }

      knownIds.add(turn.messageId);
      newTurns.push(turn);
    }

    if (newTurns.length > 0) {
      await this.storage.appendTurns(sessionId, newTurns);
    }
  }

  private async rebuildSession(sessionId: string, apiMessages: ApiMessage[]): Promise<void> {
    const turns: Turn[] = [];
    for (const api of apiMessages) {
      const turn = this.toTurn(api);
      if (!turn) continue;
      if (turn.parts.length === 0 && !turn.error) continue;
      turns.push(turn);
    }
    const info = await this.fetchSessionInfo(sessionId);
    await this.storage.rebuildFile(
      sessionId,
      {
        title: info?.title ?? "",
        startedAt: info?.createdAt ?? new Date().toISOString(),
        parentId: info?.parentId ?? null,
      },
      turns,
    );
    this.knownIds.set(sessionId, new Set(turns.map(t => t.messageId)));
  }

  async markCompaction(sessionId: string): Promise<void> {
    await this.storage.markCompaction(sessionId);
  }

  async recordPermission(sessionId: string, evt: PermissionEvent): Promise<void> {
    if (!(await this.storage.exists(sessionId))) {
      await this.createSession(sessionId);
    }
    await this.storage.appendPermissions(sessionId, [evt]);
  }

  async recordError(sessionId: string, evt: SessionError): Promise<void> {
    if (!(await this.storage.exists(sessionId))) {
      await this.createSession(sessionId);
    }
    await this.storage.appendError(sessionId, evt);
  }
}
