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
  errors: SessionError[];
}

export interface Turn {
  role: "user" | "assistant";
  messageId: string;
  timestamp: string;
  parts: Part[];
  error?: TurnError;
}

export interface TurnError {
  name: string;
  message: string;
  statusCode?: number;
  isRetryable?: boolean;
  type?: string;
}

export interface SessionError {
  timestamp: string;
  name: string;
  message: string;
  statusCode?: number;
  sessionID?: string;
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

// --- V2 API types (GET /api/session/{id}/message) ---

export interface StructuredError {
  type: string;
  message: string;
  status?: number;
  response?: { body: string };
  retryAfterMs?: number;
}

export interface ToolTextContent {
  type: "text";
  text: string;
}

export type ToolContent = ToolTextContent | { type: "file"; [k: string]: unknown };

export type ToolState =
  | { status: "streaming"; input?: Record<string, unknown> }
  | { status: "running"; input: Record<string, unknown> }
  | { status: "completed"; input: Record<string, unknown>; content: ToolContent[] }
  | { status: "error"; input: Record<string, unknown>; error: StructuredError; content?: ToolContent[] };

export interface AssistantContentText {
  type: "text";
  text: string;
}

export interface AssistantContentReasoning {
  type: "reasoning";
  text: string;
  time?: { created: number; completed?: number };
}

export interface AssistantContentTool {
  type: "tool";
  id: string;
  name: string;
  executed?: boolean;
  state: ToolState;
  time: { created: number; ran?: number; completed?: number };
}

export type AssistantContent = AssistantContentText | AssistantContentReasoning | AssistantContentTool;

interface MessageBase {
  id: string;
  time: { created: number };
  metadata?: Record<string, unknown>;
}

export interface SessionMessageUser extends MessageBase {
  type: "user";
  text: string;
  files?: unknown[];
}

export interface SessionMessageAssistant extends MessageBase {
  type: "assistant";
  agent: string;
  model: { providerID: string; modelID: string };
  content: AssistantContent[];
  error?: StructuredError;
  finish?: string;
}

export interface SessionMessageCompaction extends MessageBase {
  type: "compaction";
  status: "running" | "completed" | "failed";
  reason: "auto" | "manual";
  summary?: string;
  error?: StructuredError;
}

export interface SessionMessageIdle extends MessageBase {
  type: "idle";
  outcome: "succeeded" | "failed" | "interrupted";
  error?: StructuredError;
}

export interface SessionMessageSynthetic extends MessageBase {
  type: "synthetic";
  text: string;
  description?: string;
}

export interface SessionMessageSystem extends MessageBase {
  type: "system";
  text: string;
  description?: string;
}

export interface SessionMessageShell extends MessageBase {
  type: "shell";
  shellID: string;
  command: string;
  status: "running" | "exited" | "timeout" | "killed";
  exit?: number | string;
  output?: { output: string; cursor: number; size: number; truncated: boolean };
}

export interface SessionMessageSkill extends MessageBase {
  type: "skill";
  skill: string;
  name: string;
  text: string;
}

export interface SessionMessageAgentSwitched extends MessageBase {
  type: "agent-switched";
  agent: string;
  previous?: string;
}

export interface SessionMessageModelSwitched extends MessageBase {
  type: "model-switched";
  model: { providerID: string; modelID: string };
  previous?: { providerID: string; modelID: string };
}

export interface SessionMessageLocationSwitched extends MessageBase {
  type: "location-switched";
  location: Record<string, unknown>;
}

export type SessionMessageInfo =
  | SessionMessageUser
  | SessionMessageAssistant
  | SessionMessageCompaction
  | SessionMessageIdle
  | SessionMessageSynthetic
  | SessionMessageSystem
  | SessionMessageShell
  | SessionMessageSkill
  | SessionMessageAgentSwitched
  | SessionMessageModelSwitched
  | SessionMessageLocationSwitched;
