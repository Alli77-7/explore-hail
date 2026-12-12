import { useRef, useState } from "react";
import { AjaEmblemContext } from "./aja-bot";
import { AjaCompanion, type CompanionActivity } from "./aja-companion";
import { AjaPanel } from "./aja-panel";
import type { AjaConnection } from "./aja-client";
import type { AttachmentRule } from "./aja-attachments";
import { useAjaBriefing } from "./aja-briefing";
import { ajaTexts, type AjaLanguage } from "./texts";
import "./aja.css";
import "./aja-panel.css";

/** Everything a platform gives Aja. Only `platform` and `agentUrl` are required. */
export interface AjaConfig extends AjaConnection {
  /** The platform's name, as people say it: «ساهم», «الاستخراج الذكي»… */
  platform: string;
  /** The platform's OWN logo on Aja's chest: the path of an SVG file the platform itself serves
   *  (its header's logo, e.g. "/myapp/logo.svg"), not an outside link. Must be SVG with a transparent
   *  background: it is drawn straight on the dark chest. Never another platform's logo; without it
   *  the chest is plain. */
  emblem?: string;
  /** "ar" (default) or "en". Aja follows the platform's language. */
  language?: AjaLanguage;
  /** The signed-in person's id: a chat kept in the tab is never shown to someone else. */
  userId?: string;
  /** Three short questions under the welcome line (optional). */
  suggestions?: string[];
  /** Something Aja says once, e.g. «عندك 3 مهام متأخرة، أساعدك؟». Given, it wins over the briefing's. */
  notice?: string | null;
  /** The morning summary and overdue alerts: asked of the agent, which asks the platform's briefing tool
   *. Aja says it once and shows it in the chat; once a day, and again when it changes. */
  briefing?: boolean;
  /** CSS selector of the platform's sidebar: the character won't walk through it. "" = none. */
  wallSelector?: string;
  /** How «افتح …» moves the person. Default: a full page load to the url. Pass the router's navigate. */
  onOpenLink?: (url: string) => void;
  /** Gives the chat an attach button for these files. Without it there is none. */
  attachments?: AttachmentRule;
  /** Adds the history button. true = chats kept on this device; "server" = kept by the agent. Off unless the platform asks. */
  history?: boolean | "server";
  /** He sees what the person sees: with each question, the page's address, title and visible text go to the
   *  agent and the model, never what was typed (aja-screen.ts). Off unless the platform asks; mark a
   *  region it must never read with data-assistant-ignore. */
  readScreen?: boolean;
  /** Hide Aja (e.g. for a system admin who has no assistant). */
  hidden?: boolean;
}

/**
 * «أجا» — the one approved assistant: the character with all its moves and
 * reactions, and its chat panel. Put it once in the platform's layout.
 */
export function Aja(config: AjaConfig) {
  const language = config.language ?? "ar";
  const dir = language === "ar" ? "rtl" : "ltr";
  const texts = ajaTexts(language, config.platform);
  const openLink = config.onOpenLink ?? ((url: string) => window.location.assign(url));

  const [open, setOpen] = useState(false);
  const [activity, setActivity] = useState<CompanionActivity>("idle");
  // Aja answered while the chat was closed: shown on the character until it is opened.
  const [unreadReply, setUnreadReply] = useState(false);
  const openRef = useRef(open);
  openRef.current = open;
  const activityTimer = useRef<number>(undefined);

  const summary = useAjaBriefing(Boolean(config.briefing) && !config.hidden, config, language, config.userId);

  if (config.hidden) return null;

  return (
    <AjaEmblemContext.Provider value={config.emblem}>
      <AjaPanel
        open={open}
        onClose={() => setOpen(false)}
        connection={config}
        texts={texts}
        language={language}
        dir={dir}
        userId={config.userId}
        attachments={config.attachments}
        history={config.history}
        readScreen={config.readScreen}
        suggestions={config.suggestions ?? texts.suggestions}
        onOpenLink={(url) => {
          setOpen(false);
          openLink(url);
        }}
        briefing={summary.briefing}
        onBriefingSeen={summary.seen}
        onBriefingDismiss={summary.dismiss}
        onActivity={(next) => {
          // Results show briefly, then the character settles back to idle.
          if (next === "success" && !openRef.current) setUnreadReply(true);
          window.clearTimeout(activityTimer.current);
          setActivity(next);
          if (next !== "thinking") {
            activityTimer.current = window.setTimeout(() => setActivity("idle"), 2600);
          }
        }}
      />
      <AjaCompanion
        hidden={open}
        activity={activity}
        notice={config.notice ?? summary.briefing?.notice}
        unreadReply={unreadReply}
        texts={texts}
        dir={dir}
        wall={config.wallSelector ?? "[data-app-sidebar]"}
        onOpen={() => {
          setUnreadReply(false);
          setOpen(true);
        }}
      />
    </AjaEmblemContext.Provider>
  );
}
