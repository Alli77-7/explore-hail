import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { AjaBot, type BotMood } from "./aja-bot";
import type { CompanionActivity } from "./aja-companion";
import {
  answerCard,
  clearRemoteConversations,
  deleteRemoteConversation,
  getCurrentConversation,
  getRemoteConversation,
  listRemoteConversations,
  sendFeedback,
  sendMessage,
  type RemoteMessage,
  type AjaAction,
  type AjaBriefing,
  type AjaConnection,
  type AjaRating,
  type AjaReply,
} from "./aja-client";
import {
  CheckIcon,
  DownloadIcon,
  ExternalLinkIcon,
  HistoryIcon,
  NewChatIcon,
  PaperclipIcon,
  SendIcon,
  ShieldCheckIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  XIcon,
} from "./icons";
import {
  addAttachment,
  getAttachment,
  removeAttachment,
  type AttachmentInfo,
  type AttachmentRule,
} from "./aja-attachments";
import {
  clearConversations,
  deleteConversation,
  listConversations,
  saveConversation,
  type SavedConversation,
} from "./aja-history";
import { readPageContext } from "./aja-screen";
import { PANEL_DEFAULT, PANEL_MAX, PANEL_MIN, usePanelWidth } from "./aja-width";
import type { AjaLanguage, AjaTexts } from "./texts";

/** Default for how many files wait to be sent with one message (`attachments.maxFiles` overrides; the agent has the same limit). */
const MAX_ATTACHMENTS = 3;

interface ChatMessage {
  id: number;
  role: "user" | "assistant" | "error";
  content: string;
  /** Cards and buttons the agent attached to this reply. */
  actions?: AjaAction[];
  receivedAt?: number;
  /** A reply the person can rate, and how they rated it. */
  replyId?: string;
  rating?: AjaRating;
}

/** Where a confirm card stands; it starts "pending" until the person answers. */
type ConfirmState = "pending" | "sending" | "approved" | "cancelled" | "expired" | "failed";

let nextMessageId = 0;

/** A chat as the agent keeps it, shown again: its messages with their cards, and how each card ended. */
function fromAgent(rows: RemoteMessage[]): { messages: ChatMessage[]; states: Record<string, ConfirmState> } {
  const states: Record<string, ConfirmState> = {};
  const messages = rows.map((row): ChatMessage => {
    const actions = row.actions?.length ? row.actions : undefined;
    for (const action of actions ?? []) {
      if (action.type === "confirm" && action.state) states[action.action_id] = action.state;
    }
    return {
      id: ++nextMessageId,
      role: row.role,
      content: row.content,
      ...(actions ? { actions } : {}),
      ...(row.reply_id ? { replyId: row.reply_id } : {}),
      ...(row.rating ? { rating: row.rating } : {}),
    };
  });
  return { messages, states };
}

/**
 * Inside Arabic text, runs of Latin letters and digits (2026-08-20, photo.png, 10:30) are shown
 * left-to-right as ONE piece: otherwise the browser flips their parts («20-08-2026»).
 * An isolate (U+2066…U+2069) keeps each run together without touching the Arabic around it.
 */
function ltrRuns(text: string): string {
  return text.replace(/[A-Za-z0-9][A-Za-z0-9.\-_:/]*/g, (run) => `\u2066${run}\u2069`);
}

function newConversationId() {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

// The conversation survives moving between pages: kept for this browser tab
// only, cleared by "new chat", and never shown to another person on the tab.
const SAVED_CHAT_KEY = "aja_chat";

interface SavedChat {
  userId?: string;
  conversationId: string;
  messages: ChatMessage[];
  confirmStates: Record<string, ConfirmState>;
}

function loadSavedChat(userId: string | undefined): SavedChat | null {
  try {
    const raw = sessionStorage.getItem(SAVED_CHAT_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as SavedChat;
    if (saved.userId !== userId) {
      sessionStorage.removeItem(SAVED_CHAT_KEY);
      return null;
    }
    nextMessageId = Math.max(nextMessageId, ...saved.messages.map((message) => message.id));
    // An answer still on its way when the page changed is unknown now.
    const confirmStates = Object.fromEntries(
      Object.entries(saved.confirmStates).map(([id, state]) => [
        id,
        state === "sending" ? "failed" : state,
      ]),
    ) as Record<string, ConfirmState>;
    return { ...saved, confirmStates };
  } catch {
    return null;
  }
}

function saveChat(chat: SavedChat) {
  try {
    if (chat.messages.length === 0) sessionStorage.removeItem(SAVED_CHAT_KEY);
    else sessionStorage.setItem(SAVED_CHAT_KEY, JSON.stringify(chat));
  } catch {
    /* storage unavailable: the chat just won't survive a page change */
  }
}

/** Aja's chat: a side panel, on the end side of the screen. */
export function AjaPanel({
  open,
  onClose,
  onActivity,
  connection,
  texts,
  language,
  dir,
  userId,
  suggestions,
  attachments,
  history,
  readScreen,
  onOpenLink,
  briefing,
  onBriefingSeen,
  onBriefingDismiss,
}: {
  open: boolean;
  onClose: () => void;
  /** Lets the character react to what the assistant is doing. */
  onActivity?: (activity: CompanionActivity) => void;
  connection: AjaConnection;
  texts: AjaTexts;
  language: AjaLanguage;
  dir: "rtl" | "ltr";
  userId?: string;
  suggestions: string[];
  /** Gives the chat an attach button for these files (optional). */
  attachments?: AttachmentRule;
  /** Keeps past chats on this device and shows the history button. Off unless the platform asks. */
  history?: boolean | "server";
  /** Sends what is on the page with each question (aja-screen.ts). Off unless the platform asks. */
  readScreen?: boolean;
  onOpenLink: (url: string) => void;
  /** What waits for the person, shown under the chat until they hide it or write. */
  briefing?: AjaBriefing | null;
  onBriefingSeen?: () => void;
  onBriefingDismiss?: () => void;
}) {
  const [saved] = useState(() => loadSavedChat(userId));
  const [confirmStates, setConfirmStates] = useState<Record<string, ConfirmState>>(
    saved?.confirmStates ?? {},
  );
  const [conversationId, setConversationId] = useState(
    () => saved?.conversationId ?? newConversationId(),
  );
  const [messages, setMessages] = useState<ChatMessage[]>(saved?.messages ?? []);
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<AttachmentInfo[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const maxFiles = attachments?.maxFiles ?? MAX_ATTACHMENTS;
  // Pressing the character in the header makes it react (wave, smile, surprise, blink), then it settles back.
  const [poked, setPoked] = useState<BotMood | null>(null);
  const pokeTimer = useRef<number>(undefined);
  const pokeCount = useRef(0);
  useEffect(() => () => window.clearTimeout(pokeTimer.current), []);
  const headerRef = useRef<HTMLElement>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<SavedConversation[]>([]);
  const [busy, setBusy] = useState(false);
  // A reply taking long: he checks the clock and gets a little fed up (the same as the floating Aja does).
  const [longWait, setLongWait] = useState(false);
  useEffect(() => {
    if (!busy) return setLongWait(false);
    const timer = window.setTimeout(() => setLongWait(true), 10_000);
    return () => window.clearTimeout(timer);
  }, [busy]);
  const [lastOutcome, setLastOutcome] = useState<"success" | "error" | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const { width, handle } = usePanelWidth(dir);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    saveChat({ userId, conversationId, messages, confirmStates });
  }, [userId, conversationId, messages, confirmStates]);

  // The chat follows the person: on a page (or platform, or tab) with nothing kept here yet, it goes on
  // with the chat the agent says they are in (this sign-in). Only when they haven't started typing.
  const resumed = useRef(false);
  const messagesNow = useRef(messages);
  messagesNow.current = messages;
  useEffect(() => {
    if (history !== "server" || saved || resumed.current) return;
    resumed.current = true;
    getCurrentConversation(connection)
      .then((chat) => {
        if (!chat || messagesNow.current.length > 0) return;
        const shown = fromAgent(chat.messages);
        setConversationId(chat.id);
        setMessages(shown.messages);
        setConfirmStates(shown.states);
      })
      .catch(() => undefined); // an agent from before this (no /conversations/current): start fresh, as always
  }, [history, saved, connection]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // The box grows with what is typed (up to its max height, then it scrolls) and shrinks back when emptied.
  useEffect(() => {
    const box = inputRef.current;
    if (!box) return;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [draft, open]);

  // To the end for a new message (not when an older one is rated), and when the chat is opened.
  const lastMessageId = messages[messages.length - 1]?.id;
  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [lastMessageId, busy, open, briefing]);

  useEffect(() => {
    if (open && briefing) onBriefingSeen?.();
  }, [open, briefing, onBriefingSeen]);

  function addAssistantReply({ reply, actions, reply_id }: AjaReply) {
    setMessages((current) => [
      ...current,
      {
        id: ++nextMessageId,
        role: "assistant",
        content: reply,
        actions: actions ?? [],
        receivedAt: Date.now(),
        ...(reply_id ? { replyId: reply_id } : {}),
      },
    ]);
  }

  function addError(message: string) {
    setMessages((current) => [...current, { id: ++nextMessageId, role: "error", content: message }]);
  }

  /** Arabic words from the agent are shown as they are; anything else becomes our own line. */
  function failure(error: unknown) {
    const message = error instanceof Error ? error.message : "";
    return /[؀-ۿ]/.test(message) && language === "ar" ? message : texts.failed;
  }

  // The person's answer to a confirm card. The agent runs the pending action
  // only on approval, and only once; its reply (and any new cards) follow.
  function answer(
    action: Extract<AjaAction, { type: "confirm" }>,
    receivedAt: number,
    approved: boolean,
  ) {
    if (busy || (confirmStates[action.action_id] && confirmStates[action.action_id] !== "pending"))
      return;
    if (action.expires_in_seconds && Date.now() - receivedAt > action.expires_in_seconds * 1000) {
      setConfirmStates((current) => ({ ...current, [action.action_id]: "expired" }));
      return;
    }
    setConfirmStates((current) => ({ ...current, [action.action_id]: "sending" }));
    setBusy(true);
    onActivity?.("thinking");
    answerCard(connection, { conversationId, actionId: action.action_id, approved, language })
      .then((result) => {
        setConfirmStates((current) => ({
          ...current,
          [action.action_id]: approved ? "approved" : "cancelled",
        }));
        addAssistantReply(result);
        setLastOutcome("success");
        onActivity?.("success");
      })
      .catch((error: unknown) => {
        setConfirmStates((current) => ({ ...current, [action.action_id]: "failed" }));
        addError(failure(error));
        setLastOutcome("error");
        onActivity?.("error");
      })
      .finally(() => setBusy(false));
  }

  // Pressing the same thumb again takes the rating back. A rating that didn't reach the agent is undone.
  function rate(message: ChatMessage, value: AjaRating) {
    if (!message.replyId) return;
    const before = message.rating;
    const rating = before === value ? undefined : value;
    const show = (next: AjaRating | undefined) =>
      setMessages((current) => current.map((item) => (item.id === message.id ? { ...item, rating: next } : item)));
    show(rating);
    sendFeedback(connection, { conversationId, replyId: message.replyId, rating: rating ?? null }).catch(() =>
      show(before),
    );
  }

  function onPickFile(file: File | undefined) {
    if (!file || !attachments) return;
    const added = addAttachment(file, attachments);
    // `=== false`, not `!added.ok`: platforms built without strictNullChecks don't narrow on `!`.
    if (added.ok === false) {
      const max = `${Math.round((attachments.maxBytes / 1024 / 1024) * 10) / 10} ${texts.megabytes}`;
      setAttachError(added.reason === "type" ? texts.attachBadType : texts.attachTooBig.replace("{max}", max));
      return;
    }
    setAttachError(null);
    setPending((current) =>
      [...current.filter((item) => item.name !== added.info.name), added.info].slice(-maxFiles),
    );
  }

  function send(text: string) {
    const sent = pending;
    const message = text.trim() || (sent.length > 0 ? texts.attachedOnly : "");
    if (!message || busy) return;
    if (briefing) onBriefingDismiss?.();
    setDraft("");
    setPending([]);
    setAttachError(null);
    const shown = sent.length > 0 ? `${message}\n📎 ${sent.map((item) => item.name).join("، ")}` : message;
    setMessages((current) => [...current, { id: ++nextMessageId, role: "user", content: shown }]);
    setLastOutcome(null);
    setBusy(true);
    onActivity?.("thinking");
    const context = readScreen ? readPageContext() : undefined; // the page as it is at this question
    sendMessage(connection, { conversationId, message, language, attachments: sent, context })
      .then((result) => {
        addAssistantReply(result);
        setLastOutcome("success");
        onActivity?.("success");
      })
      .catch((error: unknown) => {
        addError(failure(error));
        setLastOutcome("error");
        onActivity?.("error");
      })
      .finally(() => setBusy(false));
  }

  // Every chat with messages is kept in the device's history (only when the platform asks).
  useEffect(() => {
    if (history !== true || messages.length === 0) return; // "server": the agent keeps the chat itself
    const first = messages.find((message) => message.role === "user")?.content ?? "";
    saveConversation(userId, {
      id: conversationId,
      title: first.split("\n")[0].slice(0, 60) || texts.newChat,
      updatedAt: Date.now(),
      messages,
      confirmStates,
    });
  }, [history, userId, conversationId, messages, confirmStates, texts.newChat]);

  function loadHistory() {
    if (history !== "server") {
      setHistoryItems(listConversations(userId));
      return;
    }
    listRemoteConversations(connection)
      .then((rows) => {
        setHistoryItems(
          rows.map((row) => ({
            id: row.id,
            title: row.title,
            updatedAt: row.updated_at * 1000,
            messages: [],
            confirmStates: {},
          })),
        );
      })
      .catch(() => setHistoryItems([]));
  }

  function pokeBot() {
    if (busy) return;
    const reactions: BotMood[] = ["wave", "happy", "surprised", "blink"];
    setPoked(reactions[pokeCount.current++ % reactions.length]);
    window.clearTimeout(pokeTimer.current);
    pokeTimer.current = window.setTimeout(() => setPoked(null), 1800);
  }

  function toggleHistory() {
    loadHistory();
    setHistoryOpen((current) => !current);
  }

  function openConversation(item: SavedConversation) {
    if (busy) return;
    if (history === "server") {
      getRemoteConversation(connection, item.id)
        .then((rows) => {
          const shown = fromAgent(rows);
          setConversationId(item.id);
          setMessages(shown.messages);
          setConfirmStates(shown.states);
          setHistoryOpen(false);
        })
        .catch(() => setHistoryItems((current) => current.filter((chat) => chat.id !== item.id)));
      return;
    }
    // The agent holds a card only for minutes: a card still waiting in an old chat has expired.
    const states: Record<string, ConfirmState> = {};
    for (const [id, state] of Object.entries(item.confirmStates)) {
      states[id] = state === "pending" || state === "sending" ? "expired" : (state as ConfirmState);
    }
    setConversationId(item.id);
    setMessages(item.messages as ChatMessage[]);
    setConfirmStates(states);
    setHistoryOpen(false);
  }

  function removeConversation(item: SavedConversation) {
    if (history === "server") {
      deleteRemoteConversation(connection, item.id)
        .catch(() => undefined)
        .finally(loadHistory);
    } else {
      deleteConversation(userId, item.id);
      setHistoryItems(listConversations(userId));
    }
    if (item.id === conversationId) {
      setMessages([]);
      setConfirmStates({});
      setConversationId(newConversationId());
    }
  }

  function clearHistory() {
    if (history === "server") void clearRemoteConversations(connection).catch(() => undefined);
    else clearConversations(userId);
    setHistoryItems([]);
    setMessages([]);
    setConfirmStates({});
    setConversationId(newConversationId());
  }

  function resetConversation() {
    if (busy) return;
    setHistoryOpen(false);
    setMessages([]);
    setConfirmStates({});
    setConversationId(newConversationId());
    inputRef.current?.focus();
  }

  if (!open) return null;

  // What he is doing now: the header's face, and the face beside his newest message.
  const mood: BotMood = busy
    ? longWait
      ? "watch"
      : "thinking"
    : Object.values(confirmStates).includes("pending")
      ? "offer" // a card waits for his answer: he holds his hand out to it
      : lastOutcome === "error"
        ? "sad"
        : lastOutcome === "success"
          ? "happy"
          : "idle";
  // The newest message of his lives; the earlier ones stay calm.
  const newestReply = busy ? undefined : [...messages].reverse().find((message) => message.role !== "user")?.id;
  const face = (shown: BotMood) => (
    <span className="aja-face" aria-hidden="true">
      <AjaBot portrait size={42} mood={shown} />
    </span>
  );

  return (
    <div dir={dir} className="aja-panel-root" data-assistant-ignore>
      <div className="aja-panel-backdrop" onClick={onClose} aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={texts.name}
        className="aja-panel"
        style={width ? ({ "--aja-panel-w": `${width}px` } as CSSProperties) : undefined}
      >
        <header ref={headerRef} className="aja-panel__header">
          <button
            type="button"
            className="aja-panel__avatar"
            onClick={pokeBot}
            aria-label={texts.name}
            title={texts.name}
          >
            <AjaBot portrait size={52} mood={poked ?? mood} />
          </button>
          <div className="aja-panel__title">
            <h2>{texts.name}</h2>
            <p>{texts.subtitle}</p>
          </div>
          {history && (
            <button
              type="button"
              onClick={toggleHistory}
              title={texts.history}
              aria-label={texts.history}
              aria-pressed={historyOpen}
              className="aja-icon-button"
            >
              <HistoryIcon />
            </button>
          )}
          <button
            type="button"
            onClick={resetConversation}
            disabled={busy}
            title={texts.newChat}
            aria-label={texts.newChat}
            className="aja-icon-button"
          >
            <NewChatIcon />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label={texts.close}
            className="aja-icon-button"
          >
            <XIcon />
          </button>
        </header>

        {history && historyOpen && (
          <HistoryView
            items={historyItems}
            texts={texts}
            language={language}
            server={history === "server"}
            top={headerRef.current?.offsetHeight ?? 64}
            onOpen={openConversation}
            onDelete={removeConversation}
            onClear={clearHistory}
          />
        )}

        <div ref={listRef} className="aja-panel__messages">
          {messages.length === 0 && (
            <div className="aja-welcome">
              <div className="aja-welcome__text">{texts.welcome}</div>
              <div className="aja-welcome__suggestions">
                {suggestions.map((suggestion) => (
                  <button key={suggestion} type="button" onClick={() => send(suggestion)}>
                    {suggestion}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((message) => (
            <div key={message.id} className={`aja-row aja-row--${message.role}`}>
              <div dir="auto" className={`aja-bubble aja-bubble--${message.role}`}>
                {message.role === "assistant" ? (
                  <SimpleMarkdown text={message.content} onOpenLink={onOpenLink} />
                ) : (
                  <span className="aja-pre">{ltrRuns(message.content)}</span>
                )}
                {message.actions?.map((action, index) =>
                  action.type === "confirm" ? (
                    <ConfirmCard
                      key={action.action_id}
                      action={action}
                      state={confirmStates[action.action_id] ?? "pending"}
                      disabled={busy}
                      texts={texts}
                      onAnswer={(approved) =>
                        answer(action, message.receivedAt ?? Date.now(), approved)
                      }
                    />
                  ) : action.type === "open_link" ? (
                    <button
                      key={`${message.id}-${index}`}
                      type="button"
                      onClick={() => onOpenLink(action.url)}
                      className="aja-action-button"
                    >
                      <ExternalLinkIcon />
                      {texts.open} {action.label}
                    </button>
                  ) : (
                    <a
                      key={`${message.id}-${index}`}
                      href={action.url}
                      download
                      className="aja-action-button"
                    >
                      <DownloadIcon />
                      {action.label}
                    </a>
                  ),
                )}
              </div>
              {message.replyId && (
                <div className="aja-rate">
                  {(["up", "down"] as const).map((value) => (
                    <button
                      key={value}
                      type="button"
                      className="aja-rate__button"
                      aria-pressed={message.rating === value}
                      aria-label={value === "up" ? texts.rateUp : texts.rateDown}
                      title={value === "up" ? texts.rateUp : texts.rateDown}
                      onClick={() => rate(message, value)}
                    >
                      {value === "up" ? <ThumbsUpIcon width={13} height={13} /> : <ThumbsDownIcon width={13} height={13} />}
                    </button>
                  ))}
                </div>
              )}
              {message.role !== "user" && face(message.id === newestReply ? mood : "idle")}
            </div>
          ))}

          {briefing && (
            <BriefingCard
              briefing={briefing}
              texts={texts}
              onDismiss={() => onBriefingDismiss?.()}
              onOpenLink={(url) => {
                onBriefingDismiss?.();
                onOpenLink(url);
              }}
            />
          )}

          {busy && (
            <div className="aja-row aja-row--assistant">
              <div className="aja-thinking">
                <span className="aja-thinking__dots">
                  <span />
                  <span />
                  <span />
                </span>
                <ThinkingLabel steps={texts.thinkingSteps} />
              </div>
              {face(mood)}
            </div>
          )}
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            send(draft);
          }}
          className="aja-panel__composer"
        >
          {attachError && (
            <p className="aja-attach-error" role="alert">
              {attachError}
            </p>
          )}
          <div className="aja-composer">
            {pending.length > 0 && (
              <div className="aja-tiles" role="list">
                {pending.map((file) => (
                  <AttachmentTile
                    key={file.name}
                    info={file}
                    removeLabel={texts.attachRemove}
                    onRemove={() => {
                      removeAttachment(file.name);
                      setPending((current) => current.filter((item) => item.name !== file.name));
                    }}
                  />
                ))}
              </div>
            )}
            <textarea
              ref={inputRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  send(draft);
                }
              }}
              rows={1}
              maxLength={4000}
              placeholder={texts.placeholder}
            />
            <div className="aja-composer__bar">
              {attachments ? (
                <>
                  <button
                    type="button"
                    className="aja-attach"
                    title={texts.attach}
                    aria-label={texts.attach}
                    disabled={busy || pending.length >= maxFiles}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <PaperclipIcon />
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    hidden
                    accept={attachments.accept.join(",")}
                    onChange={(event) => {
                      onPickFile(event.target.files?.[0]);
                      event.target.value = "";
                    }}
                  />
                </>
              ) : (
                <span />
              )}
              <button
                type="submit"
                disabled={(!draft.trim() && pending.length === 0) || busy}
                aria-label={texts.send}
                className="aja-send"
              >
                <SendIcon className="aja-send__icon" />
              </button>
            </div>
          </div>
          <p className="aja-disclaimer">{texts.disclaimer}</p>
        </form>
        <div
          className="aja-panel__resize"
          role="separator"
          aria-orientation="vertical"
          aria-label={texts.resize}
          aria-valuenow={width ?? PANEL_DEFAULT}
          aria-valuemin={PANEL_MIN}
          aria-valuemax={PANEL_MAX}
          tabIndex={0}
          {...handle}
        />
      </aside>
    </div>
  );
}

/** Words while he works, a few seconds each, then the last one stays. A slow
 *  model (one that reasons before it answers) then reads as busy, not stuck. */
const THINKING_STEP_MS = 4000;

function ThinkingLabel({ steps }: { steps: string[] }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setStep((n) => Math.min(n + 1, steps.length - 1)), THINKING_STEP_MS);
    return () => clearInterval(timer);
  }, [steps]);
  return <>{steps[step] ?? steps[0]}</>;
}

/**
 * The agent's plan, held until the person answers. Nothing has happened yet:
 * «موافق» lets the agent carry it out (once), «إلغاء» drops it.
 */
function ConfirmCard({
  action,
  state,
  disabled,
  texts,
  onAnswer,
}: {
  action: Extract<AjaAction, { type: "confirm" }>;
  state: ConfirmState;
  disabled: boolean;
  texts: AjaTexts;
  onAnswer: (approved: boolean) => void;
}) {
  const status: Record<Exclude<ConfirmState, "pending">, { label: string; tone: string }> = {
    sending: { label: texts.confirmSending, tone: "muted" },
    approved: { label: texts.confirmApproved, tone: "ok" },
    cancelled: { label: texts.confirmCancelled, tone: "muted" },
    expired: { label: texts.confirmExpired, tone: "warn" },
    failed: { label: texts.confirmFailed, tone: "bad" },
  };
  return (
    <div className="aja-card">
      <div className="aja-card__title">
        <ShieldCheckIcon />
        <span>{action.title}</span>
      </div>
      {action.summary.length > 0 && (
        <ul className="aja-card__lines">
          {action.summary.map((line, index) => (
            <li key={index}>{ltrRuns(line)}</li>
          ))}
        </ul>
      )}
      {action.items && action.items.length > 0 && (
        <ol className="aja-card__items">
          {action.items.map((item, index) => (
            <li key={index}>
              <span className="aja-card__item-title">{item.title}</span>
              {item.summary.length > 0 && (
                <ul className="aja-card__lines">
                  {item.summary.map((line, lineIndex) => (
                    <li key={lineIndex} dir="auto">
                      {ltrRuns(line)}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ol>
      )}
      {state === "pending" ? (
        <div className="aja-card__buttons">
          <button
            type="button"
            onClick={() => onAnswer(true)}
            disabled={disabled}
            className="aja-card__approve"
          >
            <CheckIcon width={14} height={14} />
            {texts.confirmApprove}
          </button>
          <button
            type="button"
            onClick={() => onAnswer(false)}
            disabled={disabled}
            className="aja-card__cancel"
          >
            {texts.cancel}
          </button>
        </div>
      ) : (
        <p className={`aja-card__status aja-card__status--${status[state].tone}`}>
          {status[state].label}
        </p>
      )}
    </div>
  );
}

/** What waits for the person: each platform's items, the most urgent first, with its buttons. */
function BriefingCard({
  briefing,
  texts,
  onDismiss,
  onOpenLink,
}: {
  briefing: AjaBriefing;
  texts: AjaTexts;
  onDismiss: () => void;
  onOpenLink: (url: string) => void;
}) {
  const morning = new Date().getHours() < 12;
  return (
    <section className="aja-card aja-briefing">
      <div className="aja-card__title">
        <span className="aja-briefing__greeting">{morning ? texts.briefingMorning : texts.briefingDay}</span>
        <button
          type="button"
          className="aja-icon-button"
          aria-label={texts.briefingDismiss}
          title={texts.briefingDismiss}
          onClick={onDismiss}
        >
          <XIcon width={14} height={14} />
        </button>
      </div>
      {briefing.sections.map((section) => (
        <div key={section.platform} className="aja-briefing__section">
          {briefing.sections.length > 1 && <h3>{section.platform_name}</h3>}
          <ul>
            {section.items.map((item, index) => (
              <li key={index} dir="auto">
                {item.level !== "info" && (
                  <span className={`aja-briefing__tag aja-briefing__tag--${item.level}`}>
                    {{ late: texts.briefingLate, action: texts.briefingAction, today: texts.briefingToday }[item.level]}
                  </span>
                )}
                {ltrRuns(item.text)}
              </li>
            ))}
          </ul>
          {section.actions.map((action, index) =>
            action.type === "open_link" ? (
              <button key={index} type="button" className="aja-action-button" onClick={() => onOpenLink(action.url)}>
                <ExternalLinkIcon />
                {texts.open} {action.label}
              </button>
            ) : (
              <a key={index} href={action.url} download className="aja-action-button">
                <DownloadIcon />
                {action.label}
              </a>
            ),
          )}
        </div>
      ))}
    </section>
  );
}

/**
 * Just enough Markdown for agent replies: paragraphs, bullet/numbered lists, **bold** and links.
 * It reads the reply as the agent wrote it and only then runs ltrRuns on the plain text: the isolates
 * ltrRuns adds would otherwise cut a link, or the number of a list item, in two.
 */
function SimpleMarkdown({ text, onOpenLink }: { text: string; onOpenLink: (url: string) => void }) {
  const blocks: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushList = () => {
    if (!list) return;
    const items = list.items.map((item, index) => <li key={index}>{inline(item, onOpenLink)}</li>);
    blocks.push(
      list.ordered ? <ol key={blocks.length}>{items}</ol> : <ul key={blocks.length}>{items}</ul>,
    );
    list = null;
  };

  for (const rawLine of text.split("\n")) {
    // A quote mark (>) in front of a line is dropped: the reply is shown as plain lines.
    const line = rawLine.trim().replace(/^(>\s*)+/, "");
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      const ordered = Boolean(numbered);
      if (list && list.ordered !== ordered) flushList();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]);
      continue;
    }
    flushList();
    if (!line) continue;
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    blocks.push(
      <p key={blocks.length} className={heading ? "aja-bold" : undefined}>
        {inline(heading ? heading[1] : line, onOpenLink)}
      </p>,
    );
  }
  flushList();

  return <div className="aja-markdown">{blocks}</div>;
}

// What inline() picks out of a line: **bold**, *italic*, [text](link), <link> and a bare link.
// A link is http(s) or a path of the site itself (/page); never anything else (javascript:, //other-site).
const INLINE_TOKEN =
  /(\*\*[^*]+\*\*|\*[^*\s][^*\n]*\*|\[[^\]\n]+\]\((?:https?:\/\/|\/(?!\/))[^\s)]+\)|<https?:\/\/[^\s>]+>|https?:\/\/[^\s<>)\]]+)/g;

function inline(text: string, onOpenLink: (url: string) => void): ReactNode {
  return text.split(INLINE_TOKEN).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={index}>{ltrRuns(part.slice(2, -2))}</strong>;
    }
    if (part.length > 2 && part.startsWith("*") && part.endsWith("*")) {
      return <em key={index}>{ltrRuns(part.slice(1, -1))}</em>;
    }
    const named = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);
    if (named) return <MessageLink key={index} url={named[2]} label={ltrRuns(named[1])} onOpenLink={onOpenLink} />;
    if (/^<https?:\/\//.test(part)) {
      const url = part.slice(1, -1);
      return <MessageLink key={index} url={url} label={linkLabel(url)} onOpenLink={onOpenLink} />;
    }
    if (/^https?:\/\//.test(part)) {
      // A full stop or comma right after a link belongs to the sentence, not to the link.
      const url = part.replace(/[.,;:!?،؛]+$/, "");
      return (
        <Fragment key={index}>
          <MessageLink url={url} label={linkLabel(url)} onOpenLink={onOpenLink} />
          {part.slice(url.length)}
        </Fragment>
      );
    }
    return <Fragment key={index}>{ltrRuns(part)}</Fragment>;
  });
}

/** What a link without a name of its own says: the map link says "Google Maps", any other its site. */
function linkLabel(url: string): string {
  try {
    const { hostname } = new URL(url);
    return /(^|\.)(maps\.google\.|goo\.gl$)/.test(hostname) ? "Google Maps" : hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** A link in a reply: a page of the site goes through the platform's own navigation, anything else opens in a new tab. */
function MessageLink({
  url,
  label,
  onOpenLink,
}: {
  url: string;
  label: ReactNode;
  onOpenLink: (url: string) => void;
}) {
  if (url.startsWith("/")) {
    return (
      <a
        href={url}
        onClick={(event) => {
          event.preventDefault();
          onOpenLink(url);
        }}
      >
        {label}
      </a>
    );
  }
  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  );
}

function formatWhen(timestamp: number, language: AjaLanguage): string {
  // Gregorian dates and the digits 0-9, in both languages.
  const locale = language === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en";
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(timestamp);
}

/** Past chats of this person on this device, laid over the messages. */
function HistoryView({
  items,
  texts,
  language,
  server,
  top,
  onOpen,
  onDelete,
  onClear,
}: {
  items: SavedConversation[];
  texts: AjaTexts;
  language: AjaLanguage;
  /** Chats kept by the agent (not on this device). */
  server: boolean;
  top: number;
  onOpen: (item: SavedConversation) => void;
  onDelete: (item: SavedConversation) => void;
  onClear: () => void;
}) {
  return (
    <div className="aja-history" style={{ top }}>
      <div className="aja-history__bar">
        <strong>{texts.history}</strong>
        {items.length > 0 && (
          <button type="button" className="aja-history__clear" onClick={onClear}>
            {texts.historyClear}
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <p className="aja-history__empty">{texts.historyEmpty}</p>
      ) : (
        <ul className="aja-history__list">
          {items.map((item) => (
            <li key={item.id}>
              <button type="button" className="aja-history__item" onClick={() => onOpen(item)}>
                <span className="aja-history__title">{item.title}</span>
                <span className="aja-history__time">{formatWhen(item.updatedAt, language)}</span>
              </button>
              <button
                type="button"
                className="aja-icon-button"
                aria-label={texts.historyDelete}
                title={texts.historyDelete}
                onClick={() => onDelete(item)}
              >
                <XIcon />
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="aja-history__note">{server ? texts.historyNoteServer : texts.historyNote}</p>
    </div>
  );
}

/** A file waiting to be sent: a small thumbnail (images), its name and size, and a button to drop it. */
function AttachmentTile({
  info,
  removeLabel,
  onRemove,
}: {
  info: AttachmentInfo;
  removeLabel: string;
  onRemove: () => void;
}) {
  const file = getAttachment(info.name);
  const [preview, setPreview] = useState<string | null>(null);
  const [dimensions, setDimensions] = useState("");

  useEffect(() => {
    if (!file || !file.type.startsWith("image/")) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    const image = new Image();
    image.onload = () => setDimensions(`${image.naturalWidth}×${image.naturalHeight}`);
    image.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return (
    <div className="aja-tile" role="listitem" title={info.name}>
      {preview ? (
        <img className="aja-tile__thumb" src={preview} alt="" />
      ) : (
        <span className="aja-tile__thumb aja-tile__thumb--file">
          <PaperclipIcon width={16} height={16} />
        </span>
      )}
      <span className="aja-tile__text">
        <span className="aja-tile__name" dir="auto">
          {ltrRuns(info.name)}
        </span>
        {dimensions && <span className="aja-tile__meta">{dimensions}</span>}
      </span>
      <button type="button" className="aja-tile__remove" aria-label={removeLabel} title={removeLabel} onClick={onRemove}>
        <XIcon width={10} height={10} />
      </button>
    </div>
  );
}

