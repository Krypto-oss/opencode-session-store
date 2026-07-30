export interface SessionFile {
  _id: string;
  title: string;
  startedAt: string;
  updatedAt: string;
  compactedAt: string | null;
  parentId: string | null;
  subSessions: string[];
  turns: Turn[];
  permissions: PermissionEvent[];
}

export interface Turn {
  role: "user" | "assistant";
  messageId: string;
  timestamp: string;
  parts: Part[];
}

export interface Part {
  type: "text" | "thinking" | "tool" | "file" | "subtask";
  text?: string;
  toolName?: string;
  toolInput?: Record<string, unknown>;
  toolOutput?: string;
  isError?: boolean;
  fileName?: string;
  mime?: string;
  agent?: string;
  prompt?: string;
  description?: string;
}

export interface PermissionEvent {
  type: "asked" | "replied";
  timestamp: string;
  permission: string;
  command?: string;
  question?: string;
  allowed?: boolean;
}

export interface IndexEntry {
  id: string;
  title: string;
  startedAt: string;
  updatedAt: string;
  parentId: string | null;
  subSessions?: IndexEntry[];
}

export interface SessionIndex {
  sessions: IndexEntry[];
}

export interface SessionInfo {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  parentId: string | null;
}
