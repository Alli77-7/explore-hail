// Past chats, kept on THIS device only (the browser's localStorage), one list per person.
// It is the screen's own memory: the agent keeps nothing about old chats here. Later a
// platform may keep them on a server instead; only this file would change.
//
// A chat is kept for MAX_AGE_DAYS, with no cap on how many. If the
// browser refuses storage (private window, blocked), the history is simply empty.

export interface SavedConversation {
  id: string;
  title: string;
  updatedAt: number;
  /** The panel's own message objects, stored as they are. */
  messages: unknown[];
  confirmStates: Record<string, string>;
}

const KEY = "aja.history.v1";
const MAX_AGE_DAYS = 30;

type Store = Record<string, SavedConversation[]>;

function read(): Store {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : {};
    return parsed && typeof parsed === "object" ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

function write(store: Store) {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    /* storage unavailable or full: the history just won't grow */
  }
}

const owner = (userId?: string) => userId ?? "anonymous";

function fresh(list: SavedConversation[] | undefined): SavedConversation[] {
  const oldest = Date.now() - MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  return (Array.isArray(list) ? list : [])
    .filter((chat) => chat && typeof chat.id === "string" && chat.updatedAt >= oldest)
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** This person's past chats, newest first. */
export function listConversations(userId?: string): SavedConversation[] {
  return fresh(read()[owner(userId)]);
}

/** Adds the chat, or updates it when its id is already there. */
export function saveConversation(userId: string | undefined, chat: SavedConversation) {
  const store = read();
  const others = fresh(store[owner(userId)]).filter((item) => item.id !== chat.id);
  store[owner(userId)] = [chat, ...others];
  write(store);
}

export function deleteConversation(userId: string | undefined, id: string) {
  const store = read();
  store[owner(userId)] = fresh(store[owner(userId)]).filter((item) => item.id !== id);
  write(store);
}

export function clearConversations(userId?: string) {
  const store = read();
  delete store[owner(userId)];
  write(store);
}
