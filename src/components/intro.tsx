"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { PoolWater } from "./pool-water";

// Shown at most once a day: introKey holds the last day it played. The same
// check runs before first paint (introGate) so returning visits never flash it.
export const introKey = "ahp-intro";
export const introGate = `try{if(localStorage.getItem("${introKey}")===new Date().toDateString())document.documentElement.dataset.intro="seen"}catch(e){}`;

const PLAY_MS = 2600; // untouched, it leaves after this
const TOUCH_MS = 2600; // each touch of the water keeps it this much longer
const MAX_MS = 12000; // but never longer than this in total
const LEAVE_MS = 550;

// The season's opening moment: sunlit pool water with the inflatable logo
// floating on it, then the app. The water ripples where it is touched; Skip
// leaves at once; reduced motion never shows it.
export function Intro() {
  const [phase, setPhase] = useState<"idle" | "playing" | "leaving" | "gone">("idle");
  const leaveTimer = useRef<number | undefined>(undefined);
  const startedAt = useRef(0);

  useEffect(() => {
    const seen = document.documentElement.dataset.intro === "seen"
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!seen) {
      try { localStorage.setItem(introKey, new Date().toDateString()); } catch { /* private mode: plays again next time */ }
      startedAt.current = performance.now();
      leaveTimer.current = window.setTimeout(() => setPhase("leaving"), PLAY_MS);
    }
    const start = window.setTimeout(() => setPhase(seen ? "gone" : "playing"), 0);
    return () => {
      window.clearTimeout(start);
      window.clearTimeout(leaveTimer.current);
    };
  }, []);

  useEffect(() => {
    if (phase !== "leaving") return;
    const timer = window.setTimeout(() => setPhase("gone"), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === "gone") return null;

  const stayForTouch = () => {
    if (phase !== "playing") return;
    const left = MAX_MS - (performance.now() - startedAt.current);
    window.clearTimeout(leaveTimer.current);
    leaveTimer.current = window.setTimeout(() => setPhase("leaving"), Math.max(Math.min(TOUCH_MS, left), 0));
  };

  return (
    <div className="intro" data-phase={phase} onPointerDown={stayForTouch}>
      {phase !== "idle" && <PoolWater open />}
      <div className="intro-float">
        <Image src="/intro-float.webp" alt="" width={765} height={900} unoptimized priority />
      </div>
      <button type="button" className="intro-skip" onPointerDown={(event) => event.stopPropagation()} onClick={() => setPhase("leaving")}>
        Skip
      </button>
    </div>
  );
}
