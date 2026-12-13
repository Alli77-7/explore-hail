// The chat window's width: the person drags its edge, the browser remembers it.
// Nothing chosen: the stylesheet's own width. A phone's window already fills the screen.

import { useCallback, useState, type KeyboardEvent, type PointerEvent } from "react";

const KEY = "aja_panel_width";
export const PANEL_MIN = 320;
export const PANEL_MAX = 900;
export const PANEL_DEFAULT = 400;
const STEP = 24;

const clamp = (width: number) => Math.round(Math.min(PANEL_MAX, Math.max(PANEL_MIN, width)));

function load(): number | null {
  try {
    const saved = Number(window.localStorage.getItem(KEY));
    return Number.isFinite(saved) && saved > 0 ? clamp(saved) : null;
  } catch {
    return null;
  }
}

function keep(width: number | null) {
  try {
    if (width === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, String(width));
  } catch {
    /* storage unavailable: the width lasts while the page does */
  }
}

/** `dir` decides which side the window is on: right-to-left, it opens on the left. */
export function usePanelWidth(dir: "rtl" | "ltr") {
  const [width, setWidth] = useState<number | null>(load);
  const set = useCallback((next: number | null) => {
    const value = next === null ? null : clamp(next);
    setWidth(value);
    keep(value);
  }, []);

  const handle = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture?.(event.pointerId);
    },
    onPointerMove(event: PointerEvent<HTMLElement>) {
      if (!event.currentTarget.hasPointerCapture?.(event.pointerId)) return;
      const panel = event.currentTarget.parentElement!.getBoundingClientRect();
      set(dir === "rtl" ? event.clientX - panel.left : panel.right - event.clientX);
    },
    onDoubleClick() {
      set(null);
    },
    onKeyDown(event: KeyboardEvent<HTMLElement>) {
      const wider = dir === "rtl" ? "ArrowRight" : "ArrowLeft";
      const narrower = dir === "rtl" ? "ArrowLeft" : "ArrowRight";
      if (event.key === wider) set((width ?? PANEL_DEFAULT) + STEP);
      else if (event.key === narrower) set((width ?? PANEL_DEFAULT) - STEP);
      else if (event.key === "Home") set(null);
      else return;
      event.preventDefault();
    },
  };

  return { width, handle };
}
