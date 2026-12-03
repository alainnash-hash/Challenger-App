"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { PoolWater } from "./pool-water";

// Shown at most once a day: introKey holds the last day it played. The same
// check runs before first paint (introGate) so returning visits never flash it.
export const introKey = "ahp-intro";
export const introGate = `try{if(localStorage.getItem("${introKey}")===new Date().toDateString())document.documentElement.dataset.intro="seen"}catch(e){}`;

const PLAY_MS = 2600;
const LEAVE_MS = 550;

// The season's opening moment: sunlit pool water with the inflatable logo
// floating on it, then the app. A tap skips it; reduced motion never shows it.
export function Intro() {
  const [phase, setPhase] = useState<"idle" | "playing" | "leaving" | "gone">("idle");

  useEffect(() => {
    const seen = document.documentElement.dataset.intro === "seen"
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!seen) {
      try { localStorage.setItem(introKey, new Date().toDateString()); } catch { /* private mode: plays again next time */ }
    }
    const start = window.setTimeout(() => setPhase(seen ? "gone" : "playing"), 0);
    const leave = seen ? undefined : window.setTimeout(() => setPhase("leaving"), PLAY_MS);
    return () => {
      window.clearTimeout(start);
      window.clearTimeout(leave);
    };
  }, []);

  useEffect(() => {
    if (phase !== "leaving") return;
    const timer = window.setTimeout(() => setPhase("gone"), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === "gone") return null;

  return (
    <div className="intro" data-phase={phase} aria-hidden="true" onPointerDown={() => setPhase("leaving")}>
      {phase !== "idle" && <PoolWater open />}
      <div className="intro-float">
        <Image src="/intro-float.webp" alt="" width={765} height={900} unoptimized priority />
      </div>
    </div>
  );
}
