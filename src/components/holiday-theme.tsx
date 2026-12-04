"use client";

import { useEffect } from "react";
import { holidayKey } from "@/lib/pre-paint";

// Holiday light (Nash, 4 Dec: "maybe light for everything ... like light
// growing out from the card"). While holiday mode is on, the whole app turns
// light (html[data-holiday], tokens in globals.css). The phone remembers the
// last day of the holiday week, so every page paints light from the start
// (holidayGate runs before first paint); Home and Missions correct it from the
// member's own rows. It is only a look: the rules are the server's.
// The status bar matches the page: holiday light or the usual dark.
const ink = { on: "#EEF4F6", off: "#0E0F12" };

export function applyHolidayTheme(until: string | null) {
  const root = document.documentElement;
  if (until) root.dataset.holiday = "on";
  else delete root.dataset.holiday;
  try {
    if (until) localStorage.setItem(holidayKey, until);
    else localStorage.removeItem(holidayKey);
  } catch {
    // Private browsing: the look still changes, it just isn't remembered.
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", until ? ink.on : ink.off);
}

// until: the last day of the holiday week while it is on, else null.
export function HolidayThemeSync({ until }: { until: string | null }) {
  useEffect(() => applyHolidayTheme(until), [until]);
  return null;
}

type Transitioning = Document & { startViewTransition?: (update: () => void) => { ready: Promise<void>; finished: Promise<void> } };

export const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// Changes the look with light that grows out of (or, going back, shrinks
// into) the element. update must change the page before it returns (use
// flushSync). Without view transitions, or with reduced motion, it simply changes.
export function revealHolidayTheme(from: HTMLElement | null, until: string | null, update: () => void) {
  const doc = document as Transitioning;
  if (!from || !doc.startViewTransition || reducedMotion()) {
    update();
    applyHolidayTheme(until);
    return;
  }
  const box = from.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  const reach = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const going = until ? "on" : "off";
  const root = document.documentElement;
  root.dataset.holidayGoing = going;
  const transition = doc.startViewTransition(() => {
    update();
    applyHolidayTheme(until);
  });
  transition.ready.then(() => {
    const small = `circle(0px at ${x}px ${y}px)`;
    const large = `circle(${reach}px at ${x}px ${y}px)`;
    root.animate({ clipPath: going === "on" ? [small, large] : [large, small] }, {
      duration: going === "on" ? 900 : 650,
      easing: going === "on" ? "cubic-bezier(0.22, 1, 0.36, 1)" : "cubic-bezier(0.64, 0, 0.78, 0)",
      pseudoElement: going === "on" ? "::view-transition-new(root)" : "::view-transition-old(root)",
    });
  }).catch(() => {});
  transition.finished.finally(() => { delete root.dataset.holidayGoing; });
}
