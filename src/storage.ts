import { mkdir, readFile, writeFile, readdir } from "fs/promises";
import { existsSync } from "fs";
import { join } from "path";
import type { SessionFile, Turn, Part, SessionInfo, PermissionEvent, SessionError, TurnError, IndexEntry, SessionIndex } from "./types";
import { cleanSessionJson, hasCorruption, corruptionSummary, appendDiagnostic } from "./diagnostics";

export class SessionStorage {
  private dir: string;

  constructor(projectDir: string) {
    this.dir = join(projectDir, ".opencode", "sessions");
  }

  async ensureDir(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
  }

  filePath(sessionId: string): string {
    return join(this.dir, `${sessionId}.json`);
  }

  async exists(sessionId: string): Promise<boolean> {
    return existsSync(this.filePath(sessionId));
  }

  private get indexPath(): string {
    return join(this.dir, "index.json");
  }

  private async toIndexEntry(file: SessionFile): Promise<IndexEntry> {
    const children: IndexEntry[] = [];
    for (const childId of file.subSessions) {
      const child = await this.load(childId);
      if (child) {
        children.push(await this.toIndexEntry(child));
      }
    }
    return {
      id: file._id,
      title: file.title,
      startedAt: file.startedAt,
      updatedAt: file.updatedAt,
      parentId: file.parentId,
      subSessions: children.length > 0 ? children : undefined,
    };
  }

  async loadIndex(): Promise<SessionIndex> {
    try {
      const raw = await readFile(this.indexPath, "utf-8");
      return JSON.parse(raw) as SessionIndex;
    } catch {
      return { sessions: [] };
    }
  }

  async saveIndex(idx: SessionIndex): Promise<void> {
    await writeFile(this.indexPath, JSON.stringify(idx, null, 2), "utf-8");
  }

  async updateIndex(sessionId: string): Promise<void> {
    const file = await this.load(sessionId);
    if (!file) return;
    const idx = await this.loadIndex();
    const entry = await this.toIndexEntry(file);
    const i = idx.sessions.findIndex(s => s.id === sessionId);
    if (i >= 0) {
      idx.sessions[i] = entry;
    } else {
      idx.sessions.push(entry);
    }
    idx.sessions.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    await this.saveIndex(idx);
  }

  async create(info: SessionInfo): Promise<string> {
    const path = this.filePath(info.id);

    const file: SessionFile = {
      _id: info.id,
      title: info.title,
      startedAt: info.createdAt,
      updatedAt: info.updatedAt,
      compactedAt: null,
      parentId: info.parentId,
      subSessions: [],
      turns: [],
      permissions: [],
      errors: [],
    };

    await writeFile(path, JSON.stringify(file, null, 2), "utf-8");
    await this.updateIndex(info.id);
    return path;
  }

  async load(sessionId: string): Promise<SessionFile | null> {
    const path = this.filePath(sessionId);
    if (!existsSync(path)) return null;
    const raw = await readFile(path, "utf-8");
    if (hasCorruption(raw)) {
      await appendDiagnostic(`corrupt session file ${sessionId}: ${corruptionSummary(raw)}`);
    }
    try {
      return JSON.parse(cleanSessionJson(raw)) as SessionFile;
    } catch (err) {
      await appendDiagnostic(`unparseable session file ${sessionId}: ${String(err)}`);
      return null;
    }
  }

  async rebuildFile(
    sessionId: string,
    meta: { title: string; startedAt: string; parentId: string | null },
    turns: Turn[],
  ): Promise<void> {
    const path = this.filePath(sessionId);
    let raw = "";
    try {
      raw = await readFile(path, "utf-8");
    } catch (err) {
      await appendDiagnostic(`rebuildFile could not read ${sessionId}: ${String(err)}`);
    }

    let permissions: PermissionEvent[] = [];
    let errors: SessionError[] = [];
    let subSessions: string[] = [];
    let compactedAt: string | null = null;
    try {
      const existing = JSON.parse(cleanSessionJson(raw)) as SessionFile;
      permissions = existing.permissions ?? [];
      errors = existing.errors ?? [];
      subSessions = existing.subSessions ?? [];
      compactedAt = existing.compactedAt ?? null;
    } catch (err) {
      await appendDiagnostic(`rebuildFile could not salvage ${sessionId}: ${String(err)}`);
    }

    const file: SessionFile = {
      _id: sessionId,
      title: meta.title,
      startedAt: meta.startedAt,
      updatedAt: new Date().toISOString(),
      compactedAt,
      parentId: meta.parentId,
      subSessions,
      turns,
      permissions,
      errors,
    };
    await this.save(file);
  }

  async scanForCorruption(): Promise<void> {
    let entries: string[] = [];
    try {
      entries = await readdir(this.dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.endsWith(".json") || entry === "index.json") continue;
      let raw = "";
      try {
        raw = await readFile(join(this.dir, entry), "utf-8");
      } catch {
        continue;
      }
      if (hasCorruption(raw)) {
        await appendDiagnostic(`corrupt session file ${entry}: ${corruptionSummary(raw)}`);
      }
    }
  }

  async save(file: SessionFile): Promise<void> {
    const path = this.filePath(file._id);
    await writeFile(path, JSON.stringify(file, null, 2), "utf-8");
    const idx = await this.loadIndex();
    const entry = await this.toIndexEntry(file);
    const i = idx.sessions.findIndex(s => s.id === file._id);
    if (i >= 0) {
      idx.sessions[i] = entry;
    } else {
      idx.sessions.push(entry);
    }
    idx.sessions.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    await this.saveIndex(idx);
  }

  async updateTurn(sessionId: string, messageId: string, parts: Part[], error?: TurnError): Promise<void> {
    const file = await this.load(sessionId);
    if (!file) return;
    const idx = file.turns.findIndex(t => t.messageId === messageId);
    if (idx === -1) return;
    file.turns[idx].parts = parts;
    if (error) file.turns[idx].error = error;
    file.updatedAt = new Date().toISOString();
    await this.save(file);
  }

  async appendTurns(sessionId: string, newTurns: Turn[]): Promise<void> {
    if (newTurns.length === 0) return;

    const file = await this.load(sessionId);
    if (!file) return;

    const existingIds = new Set(file.turns.map(t => t.messageId));
    const toAppend = newTurns.filter(t => !existingIds.has(t.messageId));
    if (toAppend.length === 0) return;

    file.turns.push(...toAppend);
    file.updatedAt = new Date().toISOString();
    await this.save(file);
  }

  async appendPermissions(sessionId: string, events: PermissionEvent[]): Promise<void> {
    if (events.length === 0) return;
    const file = await this.load(sessionId);
    if (!file) return;
    file.permissions.push(...events);
    await this.save(file);
  }

  async appendError(sessionId: string, evt: SessionError): Promise<void> {
    const file = await this.load(sessionId);
    if (!file) return;
    file.errors.push(evt);
    await this.save(file);
  }

  async markCompaction(sessionId: string): Promise<void> {
    const file = await this.load(sessionId);
    if (!file) return;
    file.compactedAt = new Date().toISOString();
    file.updatedAt = file.compactedAt;
    await this.save(file);
  }

  async addSubSession(parentId: string, childId: string): Promise<void> {
    const file = await this.load(parentId);
    if (!file) return;
    if (!file.subSessions.includes(childId)) {
      file.subSessions.push(childId);
      await this.save(file);
    }
  }

  async listSessions(): Promise<string[]> {
    const idx = await this.loadIndex();
    if (idx.sessions.length > 0) {
      const ids = idx.sessions.map(s => s.id);
      const existing: string[] = [];
      for (const id of ids) {
        if (await this.exists(id)) existing.push(id);
      }
      return existing;
    }
    const entries = await readdir(this.dir);
    return entries
      .filter(e => e.endsWith(".json") && e !== "index.json")
      .map(e => e.replace(/\.json$/, ""));
  }


}
