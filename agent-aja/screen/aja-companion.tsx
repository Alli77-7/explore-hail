import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import { AjaBot, type BotMood } from "./aja-bot";
import { MessageCircleIcon } from "./icons";
import type { AjaTexts } from "./texts";

interface Position {
  left: number;
  bottom: number;
}

/** What the assistant is doing, reported by the chat panel. */
export type CompanionActivity = "idle" | "thinking" | "success" | "error";

/** Where the person dropped him, one spot for each side (Arabic stands at the left, English at the right). */
const POSITION_KEY = "aja_companion_position";
/** Set once he has walked in on a page of this tab: on the tab's other pages he is simply there. */
const ENTERED_KEY = "aja_entered";
const DEFAULT_POSITION: Position = { left: 24, bottom: 24 };
const DEFAULT_GAP = 24;
// Width in px; the box is 4:5 (see aja-bot.tsx). The width of .aja-companion is set from it.
const BOT_SIZE = 104;
const BOT_HEIGHT = (BOT_SIZE * 20) / 16;
const MARGIN = 16;
const WALL_GAP = 6;
/** How he walks: this fast (px/s), steady, setting off and stopping over a third of a second. One cycle of two steps takes 0.8 s (aja.css). */
const WALK_SPEED = 130;
const WALK_ACCEL_S = 0.3;
const GREETING_MS = 4_000;
/** How long he stays behind the screen when sent there without a time of its own. He never goes there by himself. */
const AWAY_FOR_MS = 20_000;
/** Sent behind the screen by a drag to its edge: he stays away longer (the pointer at that edge calls him back). */
const SENT_AWAY_FOR_MS = 90_000;
/** Dropped this far past the margin, he walks off the screen instead of coming back inside. */
const EDGE_PUSH = 14;
const EDGE_RECALL = 3;
/** Behind the screen he peeks out: the head and shoulders show, half of him behind the edge. */
const PEEK_HIDDEN = 0.38;
/** Right after he has left, the pointer still resting at that edge must not call him straight back. */
const RECALL_GRACE_MS = 2_500;
/** While he stands there he waves once in a while: the first time soon, then every 12 to 20 seconds. */
const WAVE_FIRST_MS = 4_000;
const WAVE_EVERY_MS = [12_000, 20_000] as const;
const WAVE_MS = 4_400;
/** The pointer coming to him makes him wave; not again for this long, so passing over him is not a flutter. */
const HOVER_WAVE_EVERY_MS = 8_000;
/** He holds out his hand toward the chat for this long before it opens. */
const PRESENT_MS = 550;
/** Waiting for a reply: after this long he looks at his watch, for this long, again and again. */
const WATCH_AFTER_MS = 10_000;
const WATCH_FOR_MS = 4_000;

/** The spot the person dropped him at (for this side), or null: then he stands in the language's corner. */
function loadPosition(home: "left" | "right"): Position | null {
  try {
    const saved = JSON.parse(localStorage.getItem(`${POSITION_KEY}_${home}`) ?? "null") as Position | null;
    if (saved && typeof saved.left === "number" && typeof saved.bottom === "number") return saved;
  } catch {
    // Storage unavailable: he stands in the default corner.
  }
  return null;
}

/** The default corner: bottom left for Arabic (rtl), bottom right for English (ltr). */
function cornerFor(home: "left" | "right"): Position {
  const left = home === "left" ? DEFAULT_GAP : window.innerWidth - BOT_SIZE - DEFAULT_GAP;
  return { left, bottom: DEFAULT_GAP };
}

function savePosition(position: Position, home: "left" | "right") {
  try {
    localStorage.setItem(`${POSITION_KEY}_${home}`, JSON.stringify(position));
  } catch {
    // Not critical: the spot just won't be remembered.
  }
}

function hasEntered(): boolean {
  try {
    return sessionStorage.getItem(ENTERED_KEY) === "1";
  } catch {
    return false;
  }
}

function markEntered() {
  try {
    sessionStorage.setItem(ENTERED_KEY, "1");
  } catch {
    // Not critical: he just walks in again on the next page.
  }
}

/**
 * The platform's sidebar, when it is on screen, is a wall he does not walk through. Which element it
 * is: AjaConfig.wallSelector (default "[data-app-sidebar]"); no such element means no wall.
 */
let wallSelector = "[data-app-sidebar]";

function sidebarWall(): { side: "left" | "right"; edge: number } | null {
  if (typeof document === "undefined" || !wallSelector) return null;
  const el = document.querySelector(wallSelector);
  if (!el) return null;
  const box = el.getBoundingClientRect();
  if (box.width < 1 || box.right <= 1 || box.left >= window.innerWidth - 1) return null;
  return box.left + box.width / 2 < window.innerWidth / 2
    ? { side: "left", edge: box.right }
    : { side: "right", edge: box.left };
}

/** The `left` he must stay on the open side of the wall. */
function wallLimit(wall: { side: "left" | "right"; edge: number }): number {
  return wall.side === "left" ? wall.edge + WALL_GAP : wall.edge - BOT_SIZE - WALL_GAP;
}

function horizontalBounds(): { minLeft: number; maxLeft: number } {
  let minLeft = MARGIN;
  let maxLeft = window.innerWidth - BOT_SIZE - MARGIN;
  const wall = sidebarWall();
  if (wall) {
    if (wall.side === "left") minLeft = Math.max(minLeft, wallLimit(wall));
    else maxLeft = Math.min(maxLeft, wallLimit(wall));
  }
  return { minLeft, maxLeft: Math.max(minLeft, maxLeft) };
}

function clampPosition(position: Position): Position {
  if (typeof window === "undefined") return position;
  const { minLeft, maxLeft } = horizontalBounds();
  const maxBottom = window.innerHeight - BOT_HEIGHT - MARGIN;
  return {
    left: Math.min(Math.max(minLeft, position.left), maxLeft),
    bottom: Math.min(Math.max(MARGIN, position.bottom), Math.max(MARGIN, maxBottom)),
  };
}

/** Where he is on the very first paint: his spot, or just outside the screen's edge when he is about to walk in. */
function startPosition(home: "left" | "right"): Position {
  if (typeof window === "undefined") return DEFAULT_POSITION;
  const spot = loadPosition(home) ?? cornerFor(home);
  return hasEntered() ? spot : { ...spot, left: home === "left" ? -BOT_SIZE : window.innerWidth };
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * "أجا": a character standing at the corner of the page. When a page opens he walks in from
 * the edge of the screen and greets with a wave; his head and eyes follow the pointer; a
 * click opens the assistant and a drag moves him. If the sidebar moves onto him (the language switched,
 * the sidebar opened) he walks out of its way. After a minute or two alone he walks off the edge of the
 * screen and walks back in later. He never falls or performs.
 */
export function AjaCompanion({
  activity,
  notice,
  unreadReply,
  hidden,
  onOpen,
  texts,
  dir,
  wall = "[data-app-sidebar]",
}: {
  activity: CompanionActivity;
  /**
   * Something the platform wants Aja to say once (e.g. «عندك 3 مهام
   * متأخرة، أساعدك؟»). Said once per browser tab for the same text.
   */
  notice?: string | null;
  /** Aja answered while the chat was closed. */
  unreadReply: boolean;
  hidden: boolean;
  onOpen: () => void;
  texts: AjaTexts;
  dir: "rtl" | "ltr";
  /** CSS selector of the platform's sidebar, a wall he does not walk through ("" = none). */
  wall?: string;
}) {
  wallSelector = wall;
  const t = (key: keyof AjaTexts) => texts[key] as string;
  const home: "left" | "right" = dir === "rtl" ? "left" : "right";
  const homeRef = useRef(home);
  homeRef.current = home;
  const [position, setPosition] = useState<Position>(() => startPosition(home));
  const [look, setLook] = useState({ x: 0, y: 0 });
  const [blinking, setBlinking] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [walking, setWalking] = useState(false);
  /** Taking steps (a real walk, not a quick adjustment), and toward which side of the screen (+1 right, -1 left). */
  const [striding, setStriding] = useState(false);
  const [walkDir, setWalkDir] = useState<1 | -1>(1);
  const [greeting, setGreeting] = useState(false);
  const [away, setAway] = useState(false);
  const [waving, setWaving] = useState(false);
  const [presenting, setPresenting] = useState(false);
  const [watching, setWatching] = useState(false);
  /** Peeking out from this edge of the screen (he is "away" but his head shows). */
  const [peek, setPeek] = useState<"left" | "right" | null>(null);
  const peekRef = useRef(peek);
  peekRef.current = peek;
  /** He is standing in his place (not still walking in): only then does he say the platform's notice. */
  const [ready, setReady] = useState(false);
  const [bubble, setBubble] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const positionRef = useRef(position);
  positionRef.current = position;
  const walkFrame = useRef(0);
  const walkingRef = useRef(false);
  const awayRef = useRef(false);
  /** Where he stands, to come back to after being away. */
  const spotRef = useRef<Position>(DEFAULT_POSITION);
  const awaySideRef = useRef<"left" | "right">("left");
  const awayForRef = useRef(AWAY_FOR_MS);
  const awaySince = useRef(0);
  const lastHoverWave = useRef(0);
  const presentRef = useRef(false);
  const presentTimer = useRef<number>(undefined);
  const drag = useRef<{ startX: number; startY: number; origin: Position; moved: boolean } | null>(null);
  const greetTimer = useRef<number>(undefined);

  /**
   * Walks to `target` along the floor at a steady pace (it takes as long as the distance needs), setting off
   * and stopping gently. A short `ms` is a quick adjustment, not a walk: he does not take steps for it.
   */
  const walkTo = useCallback((target: Position, ms?: number, done?: () => void, remember = false) => {
    cancelAnimationFrame(walkFrame.current);
    const from = positionRef.current;
    const dx = target.left - from.left;
    const dy = target.bottom - from.bottom;
    const distance = Math.hypot(dx, dy);
    const finish = () => {
      positionRef.current = target;
      setPosition(target);
      walkingRef.current = false;
      setWalking(false);
      setStriding(false);
      if (remember) savePosition(target, homeRef.current);
      done?.();
    };
    if (reducedMotion() || distance < 1) {
      finish();
      return;
    }
    // Trapezoid: speed up over `ramp` seconds, cruise, slow down over `ramp` seconds.
    const total = ms !== undefined ? ms / 1000 : Math.max(0.6, distance / WALK_SPEED + WALK_ACCEL_S);
    const ramp = Math.min(WALK_ACCEL_S, total / 2);
    const cruise = distance / (total - ramp);
    const along = (t: number) =>
      t < ramp
        ? (0.5 * cruise * t * t) / ramp
        : t < total - ramp
          ? 0.5 * cruise * ramp + cruise * (t - ramp)
          : distance - (0.5 * cruise * (total - t) * (total - t)) / ramp;
    if (Math.abs(dx) > 1) setWalkDir(dx > 0 ? 1 : -1);
    walkingRef.current = true;
    setWalking(true);
    setStriding(ms === undefined || ms >= 500);
    const started = performance.now();
    const tick = (now: number) => {
      const t = (now - started) / 1000;
      if (t >= total) {
        finish();
        return;
      }
      const k = along(t) / distance;
      const here = { left: from.left + dx * k, bottom: from.bottom + dy * k };
      positionRef.current = here;
      setPosition(here);
      walkFrame.current = requestAnimationFrame(tick);
    };
    walkFrame.current = requestAnimationFrame(tick);
  }, []);
  /** A wave of the hand and a word of greeting. */
  const greet = useCallback(() => {
    setGreeting(true);
    setBubble(t("companionHello"));
    window.clearTimeout(greetTimer.current);
    greetTimer.current = window.setTimeout(() => {
      setGreeting(false);
      setBubble(null);
    }, GREETING_MS);
  }, [texts]);
  const greetRef = useRef(greet);
  greetRef.current = greet;

  /** Keeps him on screen and off the sidebar; if the sidebar moved onto him he walks out of its way. */
  const settle = useCallback(() => {
    if (walkingRef.current || drag.current || awayRef.current) return;
    const from = positionRef.current;
    const target = clampPosition(from);
    if (Math.abs(target.left - from.left) < 2 && Math.abs(target.bottom - from.bottom) < 2) return;
    walkTo(target);
  }, [walkTo]);
  /** Walks off the edge of the screen (the one away from the sidebar). */
  const leave = useCallback(
    (side: "left" | "right" = home, stayMs = AWAY_FOR_MS, from?: Position) => {
      const here = clampPosition(from ?? positionRef.current);
      // He comes back to where he stood, not to where he was dropped past the edge.
      spotRef.current = here;
      awayRef.current = true;
      awaySince.current = Date.now();
      awaySideRef.current = side;
      awayForRef.current = stayMs;
      setAway(true);
      setBubble(null);
      setGreeting(false);
      const outside = { ...here, left: side === "left" ? -BOT_SIZE - 24 : window.innerWidth + 24 };
      // Off behind the edge, then he leans back out to look: only his head and shoulders show.
      walkTo(
        outside,
        undefined,
        () => {
          if (!awayRef.current) return;
          setPeek(side);
          awaySince.current = Date.now();
          const peekLeft = side === "left" ? -BOT_SIZE * PEEK_HIDDEN : window.innerWidth - BOT_SIZE * (1 - PEEK_HIDDEN);
          walkTo({ ...here, left: peekLeft }, undefined, undefined, false);
        },
        false,
      );
    },
    [home, walkTo],
  );

  /** Walks back in from the edge to where he stood, and greets. */
  const comeBack = useCallback(() => {
    awayRef.current = false;
    setAway(false);
    setPeek(null);
    walkTo(clampPosition(spotRef.current), undefined, () => greetRef.current(), true);
  }, [walkTo]);
  const comeBackRef = useRef(comeBack);
  comeBackRef.current = comeBack;

  const settleRef = useRef(settle);
  settleRef.current = settle;

  // Place him on mount (storage isn't available during SSR); the first page of a tab, he walks in.
  useEffect(() => {
    const saved = loadPosition(home) ?? cornerFor(home);
    const screenRight = Math.max(MARGIN, window.innerWidth - BOT_SIZE - MARGIN);
    const spot = clampPosition({ ...saved, left: Math.min(Math.max(MARGIN, saved.left), screenRight) });
    if (!hasEntered()) {
      const outside = { ...spot, left: home === "left" ? -BOT_SIZE : window.innerWidth };
      positionRef.current = outside;
      setPosition(outside);
      // Marked at the end, so an effect that React runs twice (dev) still plays the entrance.
      walkTo(spot, undefined, () => {
        markEntered();
        setReady(true);
        greetRef.current();
      });
    } else {
      positionRef.current = spot;
      setPosition(spot);
      setReady(true);
      const first = requestAnimationFrame(() => requestAnimationFrame(() => settleRef.current()));
      later.push(() => cancelAnimationFrame(first));
    }
    const onResize = () => settleRef.current();
    window.addEventListener("resize", onResize);
    // Opening/collapsing the sidebar moves the wall.
    const sidebar = wallSelector ? document.querySelector(wallSelector) : null;
    const observer =
      sidebar && typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    if (sidebar) observer?.observe(sidebar);
    // A page that flips itself (its <html dir/lang>): once laid out again, and once more after an animated sidebar.
    const flips = typeof MutationObserver !== "undefined" ? new MutationObserver(() => afterFlip()) : null;
    flips?.observe(document.documentElement, { attributes: true, attributeFilter: ["dir", "lang"] });
    function afterFlip() {
      const ids = [window.setTimeout(onResize, 60), window.setTimeout(onResize, 450)];
      later.push(() => ids.forEach((id) => window.clearTimeout(id)));
    }
    return () => {
      window.removeEventListener("resize", onResize);
      observer?.disconnect();
      flips?.disconnect();
      later.splice(0).forEach((undo) => undo());
      cancelAnimationFrame(walkFrame.current);
      walkingRef.current = false;
      window.clearTimeout(greetTimer.current);
      window.clearTimeout(presentTimer.current);
      presentRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const later = useRef<Array<() => void>>([]).current;

  // Sent behind the edge by the person: back after a while, or at once with something to tell.
  // He stays in his place otherwise (2026-11-10: he kept walking around the page): never
  // off the screen by himself. Only the person sends him behind the edge, by dragging him past it.
  const needsHim = activity !== "idle" || unreadReply || hidden;
  const busy = needsHim || hovered || dragging || walking;
  useEffect(() => {
    if (!away) return;
    const timer = window.setTimeout(comeBack, needsHim && !walking ? 0 : awayForRef.current);
    return () => window.clearTimeout(timer);
  }, [away, needsHim, comeBack, walking]);

  // The language switched: the page flips and the sidebar may land on him.
  const firstDir = useRef(true);
  useEffect(() => {
    if (firstDir.current) {
      firstDir.current = false;
      return;
    }
    // He stands where he was left on the new language's side (or in its corner), without walking across the screen.
    if (!walkingRef.current && !drag.current && !awayRef.current) {
      const spot = clampPosition(loadPosition(home) ?? cornerFor(home));
      positionRef.current = spot;
      spotRef.current = spot;
      setPosition(spot);
    }
    const soon = window.setTimeout(() => settleRef.current(), 60);
    const again = window.setTimeout(() => settleRef.current(), 450);
    return () => {
      window.clearTimeout(soon);
      window.clearTimeout(again);
    };
  }, [dir]);

  // His head and eyes follow the pointer.
  useEffect(() => {
    let frame = 0;
    const onMove = (event: globalThis.PointerEvent) => {
      if (awayRef.current && !walkingRef.current && Date.now() - awaySince.current > RECALL_GRACE_MS) {
        const atEdge = awaySideRef.current === "left" ? event.clientX <= EDGE_RECALL : event.clientX >= window.innerWidth - 1 - EDGE_RECALL;
        if (atEdge) comeBackRef.current();
      }
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const box = rootRef.current?.getBoundingClientRect();
        if (!box) return;
        const dx = event.clientX - (box.left + box.width / 2);
        const dy = event.clientY - (box.top + box.height * 0.2);
        const distance = Math.max(1, Math.hypot(dx, dy));
        const reach = Math.min(1, distance / 160);
        setLook({ x: (dx / distance) * reach, y: (dy / distance) * reach });
      });
    };
    window.addEventListener("pointermove", onMove);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  // Natural blinking at random intervals.
  useEffect(() => {
    let timer: number;
    const schedule = () => {
      timer = window.setTimeout(
        () => {
          setBlinking(true);
          window.setTimeout(() => setBlinking(false), 140);
          schedule();
        },
        2200 + Math.random() * 3800,
      );
    };
    schedule();
    return () => window.clearTimeout(timer);
  }, []);

  // Say the platform's notice once it is known — once per tab for the same text, and only when he is
  // standing in his place. (The timer is not tied to this effect: a change below must not leave it up.)
  const noticeTimer = useRef<number>(undefined);
  useEffect(() => {
    if (!notice || !ready || walking || away || greeting) return;
    try {
      if (sessionStorage.getItem("aja_notice") === notice) return;
      sessionStorage.setItem("aja_notice", notice);
    } catch {
      /* storage unavailable: just show it */
    }
    setBubble(notice);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setBubble(null), 6000);
  }, [notice, ready, walking, away, greeting]);
  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);
  function onPointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (event.button !== 0) return;
    // Peeking out from behind the screen: a click on his head brings him back.
    if (awayRef.current) {
      comeBackRef.current();
      return;
    }
    if (walkingRef.current) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startY: event.clientY, origin: position, moved: false };
  }

  function onPointerMove(event: PointerEvent<HTMLButtonElement>) {
    const state = drag.current;
    if (!state) return;
    const dx = event.clientX - state.startX;
    const dy = event.clientY - state.startY;
    if (!state.moved && Math.hypot(dx, dy) < 5) return;
    if (!state.moved) {
      state.moved = true;
      setDragging(true);
      setBubble(null);
    }
    // The sidebar is a wall he stops at; the edges of the screen he can be pushed past (see onPointerUp).
    const wall = sidebarWall();
    const { minLeft, maxLeft } = horizontalBounds();
    const inside = clampPosition({ left: state.origin.left + dx, bottom: state.origin.bottom - dy });
    const wanted = state.origin.left + dx;
    const left =
      wanted < minLeft && wall?.side !== "left"
        ? Math.max(wanted, -BOT_SIZE * 0.55)
        : wanted > maxLeft && wall?.side !== "right"
          ? Math.min(wanted, window.innerWidth - BOT_SIZE * 0.45)
          : inside.left;
    setPosition({ left, bottom: inside.bottom });
  }

  function onPointerUp() {
    const state = drag.current;
    drag.current = null;
    if (!state) return;
    if (state.moved) {
      setDragging(false);
      const dropped = positionRef.current;
      const wall = sidebarWall();
      const { minLeft, maxLeft } = horizontalBounds();
      // Pushed to the edge of the screen: he walks off behind it.
      if (dropped.left < minLeft - EDGE_PUSH && wall?.side !== "left") return leave("left", SENT_AWAY_FOR_MS, dropped);
      if (dropped.left > maxLeft + EDGE_PUSH && wall?.side !== "right") return leave("right", SENT_AWAY_FOR_MS, dropped);
      const inside = clampPosition(dropped);
      if (inside.left !== dropped.left || inside.bottom !== dropped.bottom) walkTo(inside, 300, undefined, true);
      else savePosition(dropped, home);
      return;
    }
    open();
  }

  /** Before the chat opens he gestures toward it: "please, go ahead". */
  function open() {
    if (presentRef.current) return;
    presentRef.current = true;
    setBubble(null);
    setPresenting(true);
    presentTimer.current = window.setTimeout(
      () => {
        presentRef.current = false;
        setPresenting(false);
        onOpen();
      },
      reducedMotion() ? 0 : PRESENT_MS,
    );
  }

  /** The browser took the pointer away (a scroll, a gesture): not a click. */
  function onPointerCancel() {
    const state = drag.current;
    drag.current = null;
    if (!state?.moved) return;
    setDragging(false);
    walkTo(clampPosition(positionRef.current), 300, undefined, true);
  }

  // A long wait for a reply: now and then he looks at his watch.
  useEffect(() => {
    if (activity !== "thinking") return;
    let on = false;
    let timer = 0;
    const tick = () => {
      on = !on;
      setWatching(on);
      timer = window.setTimeout(tick, on ? WATCH_FOR_MS : WATCH_AFTER_MS);
    };
    timer = window.setTimeout(tick, WATCH_AFTER_MS);
    return () => {
      window.clearTimeout(timer);
      setWatching(false);
    };
  }, [activity]);

  // Standing around with nothing to do: a polite wave now and then.
  const standing = ready && !busy && !away && !greeting && !presenting && !bubble;
  const waved = useRef(false);
  useEffect(() => {
    if (!standing || waving) return;
    const [min, max] = WAVE_EVERY_MS;
    const timer = window.setTimeout(
      () => {
        waved.current = true;
        setWaving(true);
      },
      waved.current ? min + Math.random() * (max - min) : WAVE_FIRST_MS,
    );
    return () => window.clearTimeout(timer);
  }, [standing, waving]);
  useEffect(() => {
    if (!waving) return;
    const timer = window.setTimeout(() => setWaving(false), WAVE_MS);
    return () => window.clearTimeout(timer);
  }, [waving]);
  const mood: BotMood = peek
    ? "beckon"
    : presenting
      ? "offer"
      : activity === "error"
        ? "sad"
        : activity === "success"
          ? "happy"
          : activity === "thinking"
            ? watching
              ? "watch"
              : "thinking"
            : greeting || waving
              ? "hello"
              : hovered
                ? "wave"
                : blinking
                  ? "blink"
                  : "idle";
  const speech = away ? null : (bubble ?? (hovered && !dragging ? t("companionHello") : null));

  if (hidden) return null;

  // On the right half of the screen (English stands in the right corner) his gestures face the middle, not the edge.
  const onRightHalf = typeof window !== "undefined" && position.left + BOT_SIZE / 2 > window.innerWidth / 2;

  return (
    <div
      ref={rootRef}
      dir="rtl"
      data-assistant-ignore
      className={`aja-companion${peek ? ` is-peeking is-peek-${peek}` : ""}${onRightHalf ? " is-on-right" : ""}`}
      style={{ left: position.left, bottom: position.bottom, width: BOT_SIZE }}
    >
      {speech && (
        <div
          key={speech}
          // On the right half of the screen the bubble opens to the left, so it never runs off the edge.
          className={`aja-companion__bubble${onRightHalf ? " is-flipped" : ""}`}
          role="status"
          dir={dir}
        >
          {speech}
        </div>
      )}

      {unreadReply && !dragging && (
        <span
          className="aja-companion__badge"
          title={t("companionNewReply")}
          aria-label={t("companionNewReply")}
        >
          <MessageCircleIcon width={12} height={12} />
        </span>
      )}

      <button
        type="button"
        aria-label={t("companionOpenChat")}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerEnter={() => {
          setHovered(true);
          // The pointer coming to him: he waves (and finishes the wave even if the pointer moves on).
          if (!awayRef.current && !presentRef.current && Date.now() - lastHoverWave.current > HOVER_WAVE_EVERY_MS) {
            lastHoverWave.current = Date.now();
            setWaving(true);
          }
          // The pointer coming to his peeking head calls him out (not one that was already resting there).
          if (awayRef.current && peekRef.current && Date.now() - awaySince.current > RECALL_GRACE_MS) comeBackRef.current();
        }}
        onPointerLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            if (awayRef.current) comeBackRef.current();
            else open();
          }
        }}
        className={[
          "aja-companion__button",
          dragging && "is-dragging",
          striding && "is-walking",
          activity === "thinking" && "is-thinking",
        ]
          .filter(Boolean)
          .join(" ")}
        style={{ "--bot-size": `${BOT_SIZE}px` } as CSSProperties}
      >
        <span className="aja-companion__float">
          <AjaBot
            mood={mood}
            walking={striding}
            walkDir={walkDir}
            // Peeking, he looks into the screen.
            look={peek ? { x: 0.9, y: 0.15 } : look}
            size={BOT_SIZE}
          />
        </span>
      </button>
    </div>
  );
}


















