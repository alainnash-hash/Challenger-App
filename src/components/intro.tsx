"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { useEffect, useState } from "react";

// Shown at most once a day: introKey holds the last day it played. The same
// check runs before first paint (introGate) so returning visits never flash it.
export const introKey = "ahp-intro";
export const introGate = `try{if(localStorage.getItem("${introKey}")===new Date().toDateString())document.documentElement.dataset.intro="seen"}catch(e){}`;

const PLAY_MS = 3200;
const MAX_MS = 7000;
const LEAVE_MS = 650;

// Paper's Water shader (Apache-2.0, pinned) with the settings Nash chose on
// shaders.paper.design: the default preset on a deep green-black. It loads only
// when the intro plays, so the shader code never slows down other visits.
const Water = dynamic(() => import("@paper-design/shaders-react").then((module) => module.Water), { ssr: false });

const supportsWebGl2 = () => {
  try { return Boolean(document.createElement("canvas").getContext("webgl2")); } catch { return false; }
};

// The season's opening moment: the inflatable logo seen through dark, moving
// water, then the app. A tap or Skip leaves at once; reduced motion never shows it.
export function Intro() {
  const [phase, setPhase] = useState<"idle" | "playing" | "leaving" | "gone">("idle");
  const [shader, setShader] = useState(false);

  useEffect(() => {
    const seen = document.documentElement.dataset.intro === "seen"
      || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!seen) {
      try { localStorage.setItem(introKey, new Date().toDateString()); } catch { /* private mode: plays again next time */ }
    }
    // Without WebGL 2 the shader cannot run; the float shows still on the dark ground.
    const useShader = !seen && supportsWebGl2();
    let cancelled = false;
    let leave: number | undefined;
    const start = window.setTimeout(() => {
      setShader(useShader);
      setPhase(seen ? "gone" : "playing");
    }, 0);
    // The full play time starts once the shader code has arrived, so a slow
    // connection does not eat into it; a slow load still never holds the app up.
    const begin = () => { if (!cancelled) leave = window.setTimeout(() => setPhase("leaving"), PLAY_MS); };
    const cap = seen ? undefined : window.setTimeout(() => setPhase("leaving"), MAX_MS);
    if (useShader) import("@paper-design/shaders-react").then(begin, begin);
    else if (!seen) begin();
    return () => {
      cancelled = true;
      window.clearTimeout(start);
      window.clearTimeout(leave);
      window.clearTimeout(cap);
    };
  }, []);

  useEffect(() => {
    if (phase !== "leaving") return;
    const timer = window.setTimeout(() => setPhase("gone"), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === "gone") return null;
  const leave = () => setPhase("leaving");

  return (
    <div className="intro" data-phase={phase} onPointerDown={leave}>
      {shader ? (
        <Water className="intro-water" image="/intro-float.webp" fit="contain" scale={0.8} speed={1}
          colorBack="#000f03" colorHighlight="#ffffff" size={1} highlights={0.07} layering={0.5}
          waves={0.3} caustic={0.1} edges={0.8} />
      ) : (
        <div className="intro-still">
          <Image src="/intro-float.webp" alt="" width={765} height={900} unoptimized priority />
        </div>
      )}
      <button type="button" className="intro-skip" onPointerDown={(event) => event.stopPropagation()} onClick={leave}>
        Skip
      </button>
    </div>
  );
}
