"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import { useEffect, useState } from "react";

// The gym logo seen through dark moving water: Paper's Water shader
// (Apache-2.0, pinned) with the settings Nash chose on shaders.paper.design.
// The shader code loads only on pages that show it.
const Water = dynamic(() => import("@paper-design/shaders-react").then((module) => module.Water), { ssr: false });

export const LOGO_SRC = "/ahp-logo.png";

export function loadWaterShader() {
  return import("@paper-design/shaders-react");
}

function supportsWebGl2() {
  try { return Boolean(document.createElement("canvas").getContext("webgl2")); } catch { return false; }
}

// scale: how much of the screen the logo fills; offsetY: where it sits
// (negative moves it up). Without WebGL 2 the logo shows still in the same
// place; with reduced motion the water is drawn once and stays still.
export function UnderwaterLogo({ className, scale = 0.6, offsetY = 0 }: { className?: string; scale?: number; offsetY?: number }) {
  const [mode, setMode] = useState<"pending" | "water" | "still">("pending");
  const [calm, setCalm] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setCalm(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
      setMode(supportsWebGl2() ? "water" : "still");
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className={className ? `underwater ${className}` : "underwater"} aria-hidden="true"
      style={{ "--logo-scale": scale, "--logo-offset": offsetY } as React.CSSProperties}>
      {mode === "water" && (
        <Water className="underwater-water" image={LOGO_SRC} fit="contain" scale={scale} offsetY={offsetY}
          speed={calm ? 0 : 1} colorBack="#000f03" colorHighlight="#ffffff" size={1} highlights={0.07}
          layering={0.5} waves={0.3} caustic={0.1} edges={0.8} />
      )}
      {mode === "still" && (
        <div className="underwater-still">
          <Image src={LOGO_SRC} alt="" width={480} height={380} unoptimized priority />
        </div>
      )}
    </div>
  );
}
