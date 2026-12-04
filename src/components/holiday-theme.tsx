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

export const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

// Light that grows out of the card (going on) or shrinks back into it (going
// back to the gym). Phones lagged when the whole page was redrawn (Nash, 4 Dec:
// "the flip lags"), so this is one small soft glow, scaled up on the GPU, under
// the card and over everything else; the look changes while it covers the page.
const GLOW = 200;
export function revealHolidayTheme(from: HTMLElement | null, until: string | null) {
  if (!from || reducedMotion() || typeof from.animate !== "function") {
    applyHolidayTheme(until);
    return;
  }
  const box = from.getBoundingClientRect();
  const x = box.left + box.width / 2;
  const y = box.top + box.height / 2;
  // Big enough that the glow's soft edge clears the farthest corner.
  const scale = (2.6 * Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y))) / GLOW;
  const glow = document.createElement("div");
  glow.className = "holiday-glow";
  glow.setAttribute("aria-hidden", "true");
  glow.style.left = `${x - GLOW / 2}px`;
  glow.style.top = `${y - GLOW / 2}px`;
  document.body.append(glow);
  from.dataset.lifted = "";
  const done = () => { glow.remove(); delete from.dataset.lifted; };
  const small = "scale(0.05)", large = `scale(${scale})`;

  if (until) {
    glow.animate([{ transform: small }, { transform: large }], { duration: 620, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" })
      .finished.then(() => {
        applyHolidayTheme(until);
        return glow.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: "ease-out", fill: "forwards" }).finished;
      }).catch(() => applyHolidayTheme(until)).finally(done);
  } else {
    // Covers the light page with the same light, turns the page dark underneath, then shrinks into the card.
    glow.style.transform = large;
    applyHolidayTheme(null);
    glow.animate([{ transform: large }, { transform: small }], { duration: 560, easing: "cubic-bezier(0.64, 0, 0.78, 0)", fill: "forwards" })
      .finished.catch(() => {}).finally(done);
  }
}
