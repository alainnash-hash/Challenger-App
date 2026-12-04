"use client";

import { useEffect, useState } from "react";
import { loadWaterShader, UnderwaterLogo } from "./underwater-logo";

// Shown at most once a day: introKey holds the last day it played. The same
// check runs before first paint (introGate) so returning visits never flash it.
export const introKey = "ahp-intro";
export const introGate = `try{if(localStorage.getItem("${introKey}")===new Date().toDateString())document.documentElement.dataset.intro="seen"}catch(e){}`;

const PLAY_MS = 3200;
const MAX_MS = 7000;
const LEAVE_MS = 650;

// The opening moment: the gym logo under dark, moving water, then the app.
// A tap or Skip leaves at once; reduced motion never shows it.
export function Intro() {
  const [phase, setPhase] = useState<"idle" | "playing" | "leaving" | "gone">("idle");

  useEffect(() => {
    const seen = document.documentElement.dataset.intro === "seen"
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!seen) {
      try { localStorage.setItem(introKey, new Date().toDateString()); } catch { /* private mode: plays again next time */ }
    }
    let cancelled = false;
    let leave: number | undefined;
    const start = window.setTimeout(() => setPhase(seen ? "gone" : "playing"), 0);
    // The full play time starts once the shader code has arrived, so a slow
    // connection does not eat into it; a slow load still never holds the app up.
    const begin = () => { if (!cancelled) leave = window.setTimeout(() => setPhase("leaving"), PLAY_MS); };
    const cap = seen ? undefined : window.setTimeout(() => setPhase("leaving"), MAX_MS);
    if (!seen) loadWaterShader().then(begin, begin);
    return () => {
      cancelled = true;
      window.clearTimeout(start);
      window.clearTimeout(leave);
      window.clearTimeout(cap);
    };
  }, []);

  // Once it has played (or was skipped), mark it seen for this visit too:
  // leaving Account rebuilds this layout, and the before-paint check only
  // runs on a full page load, so without this the intro replayed on Home.
  useEffect(() => {
    if (phase === "gone") document.documentElement.dataset.intro = "seen";
  }, [phase]);

  useEffect(() => {
    if (phase !== "leaving") return;
    const timer = window.setTimeout(() => setPhase("gone"), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === "gone") return null;
  const leave = () => setPhase("leaving");

  return (
    <div className="intro" data-phase={phase} onPointerDown={leave}>
      {phase !== "idle" && <UnderwaterLogo className="intro-water" />}
      <button type="button" className="intro-skip" onPointerDown={(event) => event.stopPropagation()} onClick={leave}>
        Skip
      </button>
    </div>
  );
}
