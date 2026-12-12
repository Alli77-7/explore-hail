// The morning summary on the screen's side: asked once a page (kept a few minutes for the next one),
// shown until the person has seen it, then again on a new day or when what waits changes.

import { useCallback, useEffect, useRef, useState } from "react";
import { getBriefing, type AjaBriefing, type AjaConnection } from "./aja-client";
import type { AjaLanguage } from "./texts";

const KEEP_MS = 10 * 60 * 1000;

function read(storage: () => Storage, key: string): string | null {
  try {
    return storage().getItem(key);
  } catch {
    return null;
  }
}

function write(storage: () => Storage, key: string, value: string) {
  try {
    storage().setItem(key, value);
  } catch {
    /* storage unavailable: it is only asked, and shown, more often */
  }
}

/** Today (the person's clock) and a short fingerprint of what waits: no item's text is kept for this. */
function stamp(briefing: AjaBriefing): string {
  const text = JSON.stringify(briefing.sections.map((section) => [section.platform, section.late, section.items]));
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash * 33) ^ text.charCodeAt(i)) >>> 0;
  const now = new Date();
  return `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}|${hash}`;
}

export function useAjaBriefing(
  enabled: boolean,
  connection: AjaConnection,
  language: AjaLanguage,
  userId: string | undefined,
) {
  const [briefing, setBriefing] = useState<AjaBriefing | null>(null);
  // The platform passes a new object on every render: only what changes the answer asks again.
  const connectionRef = useRef(connection);
  connectionRef.current = connection;
  const { agentUrl } = connection;
  const who = `${userId ?? ""}:${agentUrl}`;
  const seenKey = `aja_briefing_seen:${who}`;

  useEffect(() => {
    setBriefing(null);
    if (!enabled) return;
    let gone = false;
    const show = (found: AjaBriefing | null) => {
      if (!gone && found && read(() => localStorage, seenKey) !== stamp(found)) setBriefing(found);
    };
    const leave = () => {
      gone = true;
    };
    // Kept between pages only when the platform says who is signed in: never shown to someone else.
    const keptKey = `aja_briefing:${who}:${language}`;
    try {
      const kept = JSON.parse((userId && read(() => sessionStorage, keptKey)) || "null") as {
        at: number;
        briefing: AjaBriefing | null;
      } | null;
      if (kept && Date.now() - kept.at < KEEP_MS) {
        show(kept.briefing);
        return leave;
      }
    } catch {
      /* a broken copy: ask again */
    }
    getBriefing(connectionRef.current, language)
      .then((found) => {
        if (userId) write(() => sessionStorage, keptKey, JSON.stringify({ at: Date.now(), briefing: found }));
        show(found);
      })
      .catch(() => undefined); // an agent from before this, or not reachable: no summary
    return leave;
  }, [enabled, who, language, userId, seenKey]);

  // Seen: it stays on this page, and is not brought up again until it changes or tomorrow.
  const seen = useCallback(() => {
    if (briefing) write(() => localStorage, seenKey, stamp(briefing));
  }, [briefing, seenKey]);

  const dismiss = useCallback(() => {
    seen();
    setBriefing(null);
  }, [seen]);

  return { briefing, seen, dismiss };
}
