import { mkdir, readFile, writeFile, readdir, unlink } from "fs/promises";
import { existsSync } from "fs";
import { join } from "path";
import type { SessionFile, Turn, SessionInfo, PermissionEvent } from "./types";

function timestampPath(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const ss = String(date.getSeconds()).padStart(2, "0");
  return `${y}${m}${d}_${hh}${mm}${ss}.json`;
}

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

  async create(info: SessionInfo): Promise<string> {
    const created = new Date(info.createdAt);
    const path = join(this.dir, timestampPath(created));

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
    };

    await writeFile(path, JSON.stringify(file, null, 2), "utf-8");
    return path;
  }

  async load(sessionId: string): Promise<SessionFile | null> {
    const path = this.filePath(sessionId);
    if (!existsSync(path)) return null;
    const raw = await readFile(path, "utf-8");
    return JSON.parse(raw) as SessionFile;
  }

  async save(file: SessionFile): Promise<void> {
    const path = this.filePath(file._id);
    await writeFile(path, JSON.stringify(file, null, 2), "utf-8");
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
    const entries = await readdir(this.dir);
    return entries
      .filter(e => e.endsWith(".json"))
      .map(e => e.replace(/\.json$/, ""));
  }

  async delete(sessionId: string): Promise<void> {
    const path = this.filePath(sessionId);
    if (existsSync(path)) {
      await unlink(path);
    }
  }
}
