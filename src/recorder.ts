import type { SessionStorage } from "./storage";
import type {
  Turn,
  Part,
  SessionInfo,
  PermissionEvent,
  SessionError,
  TurnError,
  SessionMessageInfo,
  SessionMessageUser,
  SessionMessageAssistant,
  SessionMessageCompaction,
  SessionMessageIdle,
  AssistantContent,
  StructuredError,
} from "./types";
import { appendDiagnostic } from "./diagnostics";

export type FetchMessages = (sessionId: string) => Promise<SessionMessageInfo[]>;
export type GetSession = (sessionId: string) => Promise<SessionInfo | null>;

function toTurnError(e: StructuredError | undefined): TurnError | undefined {
  if (!e) return undefined;
  return {
    name: e.type,
    message: e.message,
    statusCode: e.status,
    isRetryable: e.retryAfterMs !== undefined,
    type: e.type,
  };
}

function toolPart(content: Extract<AssistantContent, { type: "tool" }>): Part {
  const s = content.state;
  const completed = s.status === "completed";
  const errored = s.status === "error";
  let toolOutput: string | undefined;
  if (completed) {
    toolOutput = s.content
      .map((c) => (c.type === "text" ? c.text : `[${c.type} content]`))
      .join("\n");
  } else if (errored) {
    toolOutput = s.error.message;
  }
  return {
    type: "tool",
    toolName: content.name,
    toolInput: s.input ?? {},
    toolOutput,
    isError: errored,
  };
}

function contentToPart(c: AssistantContent): Part {
  if (c.type === "text") return { type: "text", text: c.text };
  if (c.type === "reasoning") return { type: "thinking", text: c.text };
  return toolPart(c);
}

function userToTurn(msg: SessionMessageUser): Turn {
  const parts: Part[] = [{ type: "text", text: msg.text }];
  return {
    role: "user",
    messageId: msg.id,
    timestamp: new Date(msg.time.created).toISOString(),
    parts,
  };
}

function assistantToTurn(msg: SessionMessageAssistant): Turn {
  const parts: Part[] = msg.content.map((c) => contentToPart(c));
  const turn: Turn = {
    role: "assistant",
    messageId: msg.id,
    timestamp: new Date(msg.time.created).toISOString(),
    parts,
  };
  const error = toTurnError(msg.error);
  if (error) turn.error = error;
  return turn;
}

function toTurn(msg: SessionMessageInfo): Turn | null {
  if (msg.type === "user") return userToTurn(msg);
  if (msg.type === "assistant") return assistantToTurn(msg);
  if (msg.type === "synthetic") {
    return {
      role: "user",
      messageId: msg.id,
      timestamp: new Date(msg.time.created).toISOString(),
      parts: [{ type: "text", text: msg.text }],
    };
  }
  return null;
}

function idleToError(msg: SessionMessageIdle, sessionID: string): SessionError | null {
  if (!msg.error) return null;
  const e = toTurnError(msg.error);
  if (!e) return null;
  return {
    timestamp: new Date(msg.time.created).toISOString(),
    name: e.name,
    message: e.message,
    statusCode: e.statusCode,
    sessionID,
  };
}

export class MessageRecorder {
  private storage: SessionStorage;
  private fetchMessages: FetchMessages;
  private getSession: GetSession;
  private sessionInfoCache: Map<string, SessionInfo> = new Map();
  private syncLocks: Map<string, Promise<void>> = new Map();

  constructor(storage: SessionStorage, fetchMessages: FetchMessages, getSession: GetSession) {
    this.storage = storage;
    this.fetchMessages = fetchMessages;
    this.getSession = getSession;
  }

  async fetchSessionInfo(sessionId: string): Promise<SessionInfo | null> {
    const cached = this.sessionInfoCache.get(sessionId);
    if (cached) return cached;
    const info = await this.getSession(sessionId);
    if (info) this.sessionInfoCache.set(sessionId, info);
    return info;
  }

  async createSession(
    sessionId: string,
    extra?: { title?: string; parentId?: string | null; time?: { created?: number; updated?: number } },
  ): Promise<void> {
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

    if (info.parentId) {
      const parentInfo = await this.fetchSessionInfo(info.parentId);
      if (parentInfo) {
        if (!(await this.storage.exists(info.parentId))) {
          await this.storage.create(parentInfo);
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
    const apiMessages = await this.fetchMessages(sessionId);

    const file = await this.storage.load(sessionId);
    if (!file) {
      await appendDiagnostic(`rebuilding session file for ${sessionId}: missing or unreadable`);
      await this.rebuildSession(sessionId, apiMessages);
      return;
    }

    const knownIds = new Set(file.turns.map((t) => t.messageId));

    const newTurns: Turn[] = [];
    for (const msg of apiMessages) {
      if (msg.type === "compaction") {
        if (msg.status === "completed" && !file.compactedAt) {
          await this.storage.markCompaction(sessionId);
        }
        continue;
      }
      if (msg.type === "idle") {
        const err = idleToError(msg, sessionId);
        if (err) await this.recordError(sessionId, err);
        continue;
      }

      const turn = toTurn(msg);
      if (!turn) continue;

      if (knownIds.has(turn.messageId)) {
        if (turn.parts.length > 0 || turn.error) {
          await this.storage.updateTurn(sessionId, turn.messageId, turn.parts, turn.error);
        }
        continue;
      }

      if (turn.parts.length === 0 && !turn.error) continue;

      knownIds.add(turn.messageId);
      newTurns.push(turn);
    }

    if (newTurns.length > 0) {
      await this.storage.appendTurns(sessionId, newTurns);
    }
  }

  private async rebuildSession(sessionId: string, apiMessages: SessionMessageInfo[]): Promise<void> {
    const turns: Turn[] = [];
    for (const msg of apiMessages) {
      const turn = toTurn(msg);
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
    const file = await this.storage.load(sessionId);
    if (file?.errors.some((e) => e.name === evt.name && e.message === evt.message && e.sessionID === evt.sessionID)) {
      return;
    }
    await this.storage.appendError(sessionId, evt);
  }
}
