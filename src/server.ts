import { readFile } from "fs/promises";
import { join } from "path";
import { homedir } from "os";
import { appendDiagnostic } from "./diagnostics";

export interface ServerRegistration {
  url: string;
  pid: number;
  password?: string;
  version?: string;
}

export interface MessagePage<T> {
  data: T[];
  cursor: { previous?: string; next?: string };
}

function stateDir(): string {
  const xdg = process.env.XDG_STATE_HOME;
  return xdg ? join(xdg, "opencode") : join(homedir(), ".local", "state", "opencode");
}

export async function discoverServer(): Promise<ServerRegistration | null> {
  const file = join(stateDir(), "service.json");
  try {
    const raw = await readFile(file, "utf-8");
    const parsed = JSON.parse(raw) as Partial<ServerRegistration>;
    if (typeof parsed.url !== "string" || typeof parsed.pid !== "number") return null;
    return {
      url: parsed.url,
      pid: parsed.pid,
      password: typeof parsed.password === "string" ? parsed.password : undefined,
      version: typeof parsed.version === "string" ? parsed.version : undefined,
    };
  } catch (err) {
    await appendDiagnostic(`discoverServer: could not read ${file}: ${String(err)}`);
    return null;
  }
}

function authHeader(server: ServerRegistration): string {
  const token = Buffer.from(`opencode:${server.password ?? ""}`).toString("base64");
  return `Basic ${token}`;
}

export async function fetchMessagePage<T>(
  server: ServerRegistration,
  sessionID: string,
  cursor?: string,
  limit = 100,
): Promise<MessagePage<T>> {
  const params = new URLSearchParams({ limit: String(limit) });
  if (cursor) {
    params.set("cursor", cursor);
  } else {
    params.set("order", "asc");
  }
  const res = await fetch(`${server.url}/api/session/${sessionID}/message?${params}`, {
    headers: { authorization: authHeader(server) },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(`session.messages HTTP ${res.status}: ${body}`);
  }
  return (await res.json()) as MessagePage<T>;
}

export async function fetchAllMessages<T>(
  server: ServerRegistration,
  sessionID: string,
  onPage?: (messages: T[]) => void | Promise<void>,
): Promise<T[]> {
  const all: T[] = [];
  let cursor: string | undefined;
  do {
    const page = await fetchMessagePage<T>(server, sessionID, cursor);
    all.push(...page.data);
    if (onPage) await onPage(page.data);
    cursor = page.cursor.next ?? undefined;
  } while (cursor);
  return all;
}
