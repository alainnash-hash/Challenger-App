"use client";

import { useRef, type ComponentPropsWithoutRef, type PointerEvent } from "react";

// A card with physical weight: it leans toward the pointer (hover with a mouse,
// press with a finger) and springs back on release. Styles are in globals.css.
export function TiltCard({ max = 7, className, children, ...props }: ComponentPropsWithoutRef<"section"> & { max?: number }) {
  const ref = useRef<HTMLElement>(null);
  const frame = useRef(0);

  function track(event: PointerEvent<HTMLElement>) {
    const card = ref.current;
    // A resting finger or pen is scrolling, not pointing.
    if (!card || (event.pointerType !== "mouse" && event.buttons === 0)) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const { clientX, clientY } = event;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const box = card.getBoundingClientRect();
      const x = Math.min(Math.max((clientX - box.left) / box.width, 0), 1);
      const y = Math.min(Math.max((clientY - box.top) / box.height, 0), 1);
      card.style.setProperty("--tilt-x", `${((0.5 - y) * 2 * max).toFixed(2)}deg`);
      card.style.setProperty("--tilt-y", `${((x - 0.5) * 2 * max).toFixed(2)}deg`);
      card.style.setProperty("--sheen-x", `${(x * 100).toFixed(1)}%`);
      card.style.setProperty("--sheen-y", `${(y * 100).toFixed(1)}%`);
      card.dataset.tilting = "";
    });
  }

  function release() {
    cancelAnimationFrame(frame.current);
    const card = ref.current;
    if (!card) return;
    delete card.dataset.tilting;
    card.style.removeProperty("--tilt-x");
    card.style.removeProperty("--tilt-y");
  }

  return (
    <section ref={ref} className={className ? `tilt-card ${className}` : "tilt-card"}
      onPointerDown={track} onPointerMove={track} onPointerLeave={release} onPointerCancel={release}
      onPointerUp={(event) => { if (event.pointerType !== "mouse") release(); }} {...props}>
      {children}
    </section>
  );
}
