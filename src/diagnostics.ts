import { appendFile, mkdir } from "fs/promises";
import { dirname, join } from "path";

let logPath: string | null = null;

export function initDiagnostics(projectDir: string): void {
  logPath = join(projectDir, ".opencode", "sessions", "sync-errors.log");
}

export async function appendDiagnostic(message: string): Promise<void> {
  if (!logPath) return;
  try {
    await mkdir(dirname(logPath), { recursive: true });
    await appendFile(logPath, `${new Date().toISOString()} ${message}\n`, "utf-8");
  } catch {
    // diagnostics must never break the sync path
  }
}

const controlChars = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function hasCorruption(raw: string): boolean {
  return raw.includes("\u0000") || controlChars.test(raw);
}

export function cleanSessionJson(raw: string): string {
  return raw.replace(/\u0000+$/g, "").replace(controlChars, "");
}

export function corruptionSummary(raw: string): string {
  const trailingNul = raw.length - raw.replace(/\u0000+$/, "").length;
  const stripped = raw.replace(controlChars, "");
  const otherControl = raw.length - stripped.length - trailingNul;
  return `bytes=${raw.length} trailingNul=${trailingNul} otherControlChars=${otherControl}`;
}
