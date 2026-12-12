// How Aja's screen talks to its agent (agent/ in this package). The same
// contract on every platform — so the screen never changes:
//
//   POST {agentUrl}/chat     {conversation_id, message, language} -> AjaReply
//   POST {agentUrl}/confirm  {conversation_id, action_id, approved, language} -> AjaReply
//   GET  {agentUrl}/conversations/current  -> the chat the person is in (it goes on across pages)
//   POST {agentUrl}/feedback {conversation_id, reply_id, rating}        👍👎 on a reply
//   GET  {agentUrl}/briefing?language -> what waits for the person (the morning summary)
//
// Who the person is travels with every call: the session cookie (same site,
// `credentials: "include"`) and/or the headers the platform gives
// (AjaConfig.getHeaders, e.g. `Authorization: Bearer <session token>`).

import type { AttachmentInfo } from "./aja-attachments";
import type { PageContext } from "./aja-screen";
import type { AjaLanguage } from "./texts";

/** What the agent asks the screen to show under its reply. */
export type AjaAction =
  | {
      /** A change waiting for the person's «موافق». Nothing has happened yet. */
      type: "confirm";
      action_id: string;
      title: string;
      summary: string[];
      /** Several steps under one «موافق»: each listed with its own lines, run in order. */
      items?: { title: string; summary: string[] }[];
      expires_in_seconds?: number;
      /** Only on a chat opened again from the agent (history="server"): how the card ended. */
      state?: "pending" | "approved" | "cancelled" | "expired" | "failed";
    }
  | {
      /** A button «افتح …» that opens a page or link on the platform. */
      type: "open_link";
      label: string;
      url: string;
    }
  | {
      /** A button that downloads a file the platform made. */
      type: "download";
      label: string;
      url: string;
    };

export interface AjaReply {
  reply: string;
  actions: AjaAction[];
  /** What 👍👎 point at (absent on the agent's fixed lines, and from an older agent). */
  reply_id?: string;
}

export type AjaRating = "up" | "down";

/** What waits for the person, from the platforms' own briefing tools. */
export interface AjaBriefing {
  /** What Aja says beside the character; null when nothing is overdue or needs the person. */
  notice: string | null;
  sections: {
    platform: string;
    platform_name: string;
    late: number;
    action: number;
    items: { text: string; level: "late" | "action" | "today" | "info" }[];
    actions: Extract<AjaAction, { type: "open_link" | "download" }>[];
  }[];
}

export interface AjaConnection {
  /** Where the agent answers, e.g. "/myapp/aja" or "http://127.0.0.1:8100". */
  agentUrl: string;
  /** Extra headers for every call (identity). Called each time, so a fresh token is used. */
  getHeaders?: () => Record<string, string> | Promise<Record<string, string>>;
}

export class AjaError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
    this.name = "AjaError";
  }
}

async function post(
  connection: AjaConnection,
  path: "/chat" | "/confirm",
  body: Record<string, unknown>,
): Promise<AjaReply> {
  const headers = new Headers({ "content-type": "application/json" });
  for (const [name, value] of Object.entries((await connection.getHeaders?.()) ?? {})) {
    headers.set(name, value);
  }
  const response = await fetch(`${connection.agentUrl.replace(/\/$/, "")}${path}`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => null)) as
    | (Partial<AjaReply> & { message?: string; detail?: string })
    | null;
  if (!response.ok) {
    throw new AjaError(String(payload?.message ?? payload?.detail ?? ""), response.status);
  }
  return {
    reply: payload?.reply ?? "",
    actions: Array.isArray(payload?.actions) ? payload.actions : [],
    ...(payload?.reply_id ? { reply_id: payload.reply_id } : {}),
  };
}

export function sendMessage(
  connection: AjaConnection,
  data: {
    conversationId: string;
    message: string;
    language: AjaLanguage;
    /** Name, type and size only: the file itself never leaves the browser. */
    attachments?: AttachmentInfo[];
    /** What the person is looking at, when the platform turned it on (aja-screen.ts). */
    context?: PageContext;
  },
) {
  return post(connection, "/chat", {
    conversation_id: data.conversationId,
    message: data.message,
    language: data.language,
    attachments: data.attachments ?? [],
    ...(data.context ? { context: data.context } : {}),
  });
}

export function answerCard(
  connection: AjaConnection,
  data: { conversationId: string; actionId: string; approved: boolean; language: AjaLanguage },
) {
  return post(connection, "/confirm", {
    conversation_id: data.conversationId,
    action_id: data.actionId,
    approved: data.approved,
    language: data.language,
  });
}

/** One message of a chat as the agent keeps it, with the cards and buttons that came with the reply. */
export interface RemoteMessage {
  role: "user" | "assistant";
  content: string;
  actions?: AjaAction[] | null;
  reply_id?: string;
  rating?: AjaRating;
}

/** A past chat as the agent lists it (history="server"). */
export interface RemoteConversation {
  id: string;
  title: string;
  /** Epoch seconds. */
  updated_at: number;
}

async function callAgent(connection: AjaConnection, path: string, method: "GET" | "DELETE"): Promise<unknown> {
  const headers = new Headers();
  for (const [name, value] of Object.entries((await connection.getHeaders?.()) ?? {})) {
    headers.set(name, value);
  }
  const response = await fetch(`${connection.agentUrl.replace(/\/$/, "")}${path}`, {
    method,
    headers,
    credentials: "include",
  });
  if (!response.ok) throw new AjaError("", response.status);
  return response.json().catch(() => null);
}

/** 👍👎 on a reply; null takes the rating back. */
export async function sendFeedback(
  connection: AjaConnection,
  data: { conversationId: string; replyId: string; rating: AjaRating | null },
): Promise<void> {
  const headers = new Headers({ "content-type": "application/json" });
  for (const [name, value] of Object.entries((await connection.getHeaders?.()) ?? {})) {
    headers.set(name, value);
  }
  const response = await fetch(`${connection.agentUrl.replace(/\/$/, "")}/feedback`, {
    method: "POST",
    headers,
    credentials: "include",
    body: JSON.stringify({ conversation_id: data.conversationId, reply_id: data.replyId, rating: data.rating }),
  });
  if (!response.ok) throw new AjaError("", response.status);
}

/** What waits for the person, or null when nothing does. */
export async function getBriefing(
  connection: AjaConnection,
  language: AjaLanguage,
): Promise<AjaBriefing | null> {
  const query = new URLSearchParams({ language });
  const briefing = (await callAgent(connection, `/briefing?${query}`, "GET")) as AjaBriefing | null;
  return Array.isArray(briefing?.sections) && briefing.sections.length > 0 ? briefing : null;
}

export async function listRemoteConversations(connection: AjaConnection): Promise<RemoteConversation[]> {
  const rows = await callAgent(connection, "/conversations", "GET");
  return Array.isArray(rows) ? (rows as RemoteConversation[]) : [];
}

export async function getRemoteConversation(
  connection: AjaConnection,
  id: string,
): Promise<RemoteMessage[]> {
  const chat = (await callAgent(connection, `/conversations/${encodeURIComponent(id)}`, "GET")) as {
    messages?: RemoteMessage[];
  } | null;
  return Array.isArray(chat?.messages) ? chat.messages : [];
}

/** The chat the person is in now (the latest of this sign-in), or null: it goes on on every page. */
export async function getCurrentConversation(
  connection: AjaConnection,
): Promise<{ id: string; messages: RemoteMessage[] } | null> {
  const chat = (await callAgent(connection, "/conversations/current", "GET")) as {
    id?: string | null;
    messages?: RemoteMessage[];
  } | null;
  if (!chat?.id || !Array.isArray(chat.messages) || chat.messages.length === 0) return null;
  return { id: chat.id, messages: chat.messages };
}

export async function deleteRemoteConversation(connection: AjaConnection, id: string): Promise<void> {
  await callAgent(connection, `/conversations/${encodeURIComponent(id)}`, "DELETE");
}

export async function clearRemoteConversations(connection: AjaConnection): Promise<void> {
  await callAgent(connection, "/conversations", "DELETE");
}
