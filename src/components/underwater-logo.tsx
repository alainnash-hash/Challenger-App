"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { placeImage, type Box } from "@/lib/domain/image-placement";

// The gym logo seen through dark moving water: Paper's Water shader
// (Apache-2.0, pinned) with the settings Nash chose on shaders.paper.design.
// The shader code loads only on pages that show it.
const Water = dynamic(() => import("@paper-design/shaders-react").then((module) => module.Water), { ssr: false });

// The logo with a soft dark halo behind its strokes (made from ahp-logo.png),
// so it reads on the light lagoon water. The halo adds 48px on every side.
const LOGO_SRC = "/ahp-logo-water.png";
const LOGO_ASPECT = 576 / 476;
// Pool water with white light. The colour follows --pool-base where the water sits (muted brand green; the
// Survivor card and holiday mode keep sea teal); this is the fallback before it is read.
const WATER_COLOUR = "#1F7A46";
const LIGHT_COLOUR = "#ffffff";
// How far the water leans toward a finger or the mouse, in degrees.
const LEAN = 3;
// The logo fills this much of its slot, so the water shows around it.
const FILL = 0.72;

function supportsWebGl2() {
  try { return Boolean(document.createElement("canvas").getContext("webgl2")); } catch { return false; }
}

type Ripple = { id: number; x: number; y: number };

// anchorId: the page element the logo should sit over (its box, keeping the
// logo's shape); without it the logo is centred. logo={false}: water only.
// interactive: "page" (or true) leans the water toward the pointer or a pressed
// finger and ripples every tap on the page; "card" ripples taps on the element
// the water sits in, without leaning (a tilt card does its own leaning).
// Reduced motion: still water, no lean, no ripples. No WebGL 2: still logo.
export function UnderwaterLogo({ className, anchorId, interactive = false, logo = true }: {
  className?: string;
  anchorId?: string;
  interactive?: boolean | "page" | "card";
  logo?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<"pending" | "water" | "still">("pending");
  const [calm, setCalm] = useState(false);
  const [water, setWater] = useState(WATER_COLOUR);
  const [target, setTarget] = useState<Box | null>(null);
  const [canvas, setCanvas] = useState({ width: 0, height: 0 });
  const [ripples, setRipples] = useState<Ripple[]>([]);

  useEffect(() => {
    const start = () => {
      // Some browsers (and test runners) have no matchMedia: then motion stays on.
      setCalm(typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
      // Read where the water sits, so a card can choose its own (the Survivor card keeps blue water).
      setWater(getComputedStyle(host.current ?? document.documentElement).getPropertyValue("--pool-base").trim() || WATER_COLOUR);
      setMode(supportsWebGl2() ? "water" : "still");
    };
    // The logo versions are the page, so they start at once. Water behind a card waits until the
    // page has drawn and settled (the card is already pool-coloured), so the shader's download and first frames
    // don't compete with hydration and the first taps.
    if (logo || typeof window.requestIdleCallback !== "function") {
      const timer = window.setTimeout(start, logo ? 0 : 300);
      return () => window.clearTimeout(timer);
    }
    const idle = window.requestIdleCallback(start, { timeout: 1500 });
    return () => window.cancelIdleCallback(idle);
  }, [logo]);

  // Measure where the logo should go, and keep it there as the page resizes.
  // Water on its own fills its box, so there is nothing to measure.
  useEffect(() => {
    const element = host.current;
    if (!element || !logo) return;
    const measure = () => {
      const area = element.getBoundingClientRect();
      const anchor = anchorId ? document.getElementById(anchorId)?.getBoundingClientRect() : undefined;
      setCanvas({ width: area.width, height: area.height });
      setTarget(anchor && anchor.width > 0
        ? { centerX: anchor.left + anchor.width / 2 - area.left, centerY: anchor.top + anchor.height / 2 - area.top, width: anchor.width * FILL, height: anchor.height * FILL }
        : { centerX: area.width / 2, centerY: area.height / 2, width: Math.min(area.width * 0.62, 360), height: area.height * 0.4 });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    const anchor = anchorId ? document.getElementById(anchorId) : null;
    if (anchor) observer.observe(anchor);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [anchorId, logo]);

  // Lean and ripples. On a page the listeners sit on the window because the
  // water is behind the page; they only read the pointer and never block a tap.
  useEffect(() => {
    const element = host.current;
    if (!element || !interactive || calm || mode === "pending") return;
    const cardOnly = interactive === "card";
    // A card listens only to its own taps; a page listens to the whole window.
    const source: EventTarget = cardOnly ? element.parentElement ?? element : window;
    let frame = 0;
    let nextId = 0;
    const lean = (x: number, y: number) => {
      if (cardOnly) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        element.style.setProperty("--lean-x", `${((0.5 - y / window.innerHeight) * 2 * LEAN).toFixed(2)}deg`);
        element.style.setProperty("--lean-y", `${((x / window.innerWidth - 0.5) * 2 * LEAN).toFixed(2)}deg`);
        element.dataset.leaning = "";
      });
    };
    const settle = () => {
      cancelAnimationFrame(frame);
      delete element.dataset.leaning;
      element.style.removeProperty("--lean-x");
      element.style.removeProperty("--lean-y");
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === "mouse" || event.buttons !== 0) lean(event.clientX, event.clientY);
    };
    const onDown = (event: PointerEvent) => {
      lean(event.clientX, event.clientY);
      const box = element.getBoundingClientRect();
      const ripple = { id: nextId++, x: event.clientX - box.left, y: event.clientY - box.top };
      setRipples((current) => [...current.slice(-4), ripple]);
      window.setTimeout(() => setRipples((current) => current.filter((item) => item.id !== ripple.id)), 1600);
    };
    const onUp = (event: PointerEvent) => { if (event.pointerType !== "mouse") settle(); };
    const listen = (target: EventTarget, type: string, handler: (event: PointerEvent) => void) =>
      target.addEventListener(type, handler as EventListener, { passive: true });
    const unlisten = (target: EventTarget, type: string, handler: (event: PointerEvent) => void) =>
      target.removeEventListener(type, handler as EventListener);
    listen(source, "pointermove", onMove);
    listen(source, "pointerdown", onDown);
    listen(source, "pointerup", onUp);
    listen(source, "pointercancel", settle);
    document.documentElement.addEventListener("pointerleave", settle);
    return () => {
      cancelAnimationFrame(frame);
      unlisten(source, "pointermove", onMove);
      unlisten(source, "pointerdown", onDown);
      unlisten(source, "pointerup", onUp);
      unlisten(source, "pointercancel", settle);
      document.documentElement.removeEventListener("pointerleave", settle);
    };
  }, [interactive, calm, mode]);

  const placement = target ? placeImage(canvas, LOGO_ASPECT, target) : null;
  const stillWidth = target ? Math.min(target.width, target.height * LOGO_ASPECT) : 0;

  return (
    <div ref={host} className={className ? `underwater ${className}` : "underwater"} aria-hidden="true">
      {mode === "water" && logo && placement && (
        <Water className="underwater-water" image={LOGO_SRC} fit="contain" scale={placement.scale}
          offsetX={placement.offsetX} offsetY={placement.offsetY} speed={calm ? 0 : 1}
          colorBack={water} colorHighlight={LIGHT_COLOUR} size={1} highlights={0.07}
          layering={0.5} waves={0.3} caustic={0.1} edges={0.8} />
      )}
      {mode === "water" && !logo && (
        <Water className="underwater-water" speed={calm ? 0 : 1} colorBack={water} colorHighlight={LIGHT_COLOUR}
          size={1} highlights={0.07} layering={0.5} waves={0.3} caustic={0.1} edges={0.8} />
      )}
      {mode === "still" && logo && target && (
        // A plain <img>: the logo is decoration here and the page names it.
        // eslint-disable-next-line @next/next/no-img-element
        <img className="underwater-still" src={LOGO_SRC} alt="" width={576} height={476}
          style={{ left: target.centerX - stillWidth / 2, top: target.centerY - stillWidth / LOGO_ASPECT / 2, width: stillWidth } as CSSProperties} />
      )}
      {ripples.map((ripple) => <span key={ripple.id} className="underwater-ripple" style={{ left: ripple.x, top: ripple.y }} />)}
    </div>
  );
}
