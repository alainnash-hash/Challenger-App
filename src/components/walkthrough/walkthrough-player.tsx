"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Pause, Play, X } from "lucide-react";
import { SCENES, step, writeSeen } from "@/lib/domain/walkthrough";
import { Scene } from "./scenes";

// The "How to start" player: full screen, about a minute, captions as real text. It moves on by itself;
// a tap on the picture skips ahead, and the arrows go back and forward. Pause is always there (anything
// that moves on its own for over 5 seconds must be stoppable). With reduced motion it is a plain stepper:
// the same words and pictures, nothing moves and nothing advances until the member does.
// The dialog keeps focus inside it, Escape closes it, and closing puts focus back where it was.
const query = "(prefers-reduced-motion: reduce)";
const subscribe = (notify: () => void) => {
  if (typeof window.matchMedia !== "function") return () => {};
  const media = window.matchMedia(query);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};
const reducedNow = () => typeof window.matchMedia === "function" && window.matchMedia(query).matches;
const useReducedMotion = () => useSyncExternalStore(subscribe, reducedNow, () => false);

const focusable = "button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex='-1'])";

export function WalkthroughPlayer({ onClose, onWatched }: { onClose: () => void; onWatched?: () => void }) {
  const reduced = useReducedMotion();
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  // Held while a finger or the mouse is down anywhere on it: touching the screen stops the clock.
  const [holding, setHolding] = useState(false);
  const heldAt = useRef(0);
  // A long press only held the clock: letting go must not also count as a tap that skips ahead.
  const longPress = useRef(false);
  const dialog = useRef<HTMLDivElement>(null);
  const scene = SCENES[index]!;
  const last = index === SCENES.length - 1;
  const auto = playing && !reduced && !last && !holding;
  // How much of this scene is left, so a pause and a play carry on where they stopped.
  const remaining = useRef(SCENES[0]!.ms);

  useEffect(() => { remaining.current = scene.ms; }, [index, scene.ms]);
  useEffect(() => {
    if (!auto) return;
    const startedAt = Date.now();
    const timer = setTimeout(() => setIndex((now) => step(now, 1)), remaining.current);
    return () => { clearTimeout(timer); remaining.current = Math.max(0, remaining.current - (Date.now() - startedAt)); };
  }, [auto, index]);

  // Reaching the end is "watched": the Home card goes away.
  const watched = useRef(onWatched);
  useEffect(() => { watched.current = onWatched; });
  useEffect(() => { if (last) { writeSeen("seen"); watched.current?.(); } }, [last]);

  useEffect(() => {
    if (!holding) return;
    const release = () => { if (Date.now() - heldAt.current >= 350) longPress.current = true; setHolding(false); };
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => { window.removeEventListener("pointerup", release); window.removeEventListener("pointercancel", release); };
  }, [holding]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const page = document.documentElement;
    const overflow = page.style.overflow;
    page.style.overflow = "hidden";
    return () => { page.style.overflow = overflow; opener?.focus?.(); };
  }, []);

  function keys(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") { event.stopPropagation(); onClose(); return; }
    if (event.key === "ArrowRight") { setIndex((now) => step(now, 1)); return; }
    if (event.key === "ArrowLeft") { setIndex((now) => step(now, -1)); return; }
    if (event.key !== "Tab" || !dialog.current) return;
    const items = [...dialog.current.querySelectorAll<HTMLElement>(focusable)];
    if (items.length === 0) { event.preventDefault(); return; }
    const first = items[0]!;
    const end = items[items.length - 1]!;
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === dialog.current)) { event.preventDefault(); end.focus(); }
    else if (!event.shiftKey && active === end) { event.preventDefault(); first.focus(); }
  }

  const next = () => setIndex((now) => step(now, 1));
  const back = () => setIndex((now) => step(now, -1));

  return createPortal(
    <div ref={dialog} className="wt" role="dialog" aria-modal="true" aria-labelledby="wt-title" tabIndex={-1} onKeyDown={keys} onPointerDown={() => { heldAt.current = Date.now(); longPress.current = false; setHolding(true); }}
      data-static={reduced || undefined} data-playing={auto || undefined} data-last={last || undefined} data-scene={scene.id}>
      <header className="wt-top">
        <h2 id="wt-title">How Summer Survivor works</h2>
        <button type="button" className="wt-icon" onClick={onClose} aria-label="Close"><X size={22} aria-hidden="true" /></button>
      </header>

      <ol className="wt-progress" aria-label={`Scene ${index + 1} of ${SCENES.length}: ${scene.name}`}>
        {SCENES.map((item, position) => (
          <li key={item.id} data-state={position < index ? "done" : position === index ? "now" : "todo"} style={{ "--ms": `${item.ms}ms` } as CSSProperties}><span /></li>
        ))}
      </ol>

      {/* A tap anywhere on the picture skips ahead. The arrows do the same for a keyboard and a screen reader. */}
      <div className="wt-stage" onClick={() => { if (longPress.current) { longPress.current = false; return; } if (!last) next(); }} role="presentation">
        <Scene key={scene.id} id={scene.id} animate={!reduced} />
      </div>

      <div className="wt-caption" aria-live="polite" aria-atomic="true">
        <p className="wt-step">{reduced ? `Step ${index + 1} of ${SCENES.length}` : `${index + 1} of ${SCENES.length}`} · {scene.name}</p>
        <p key={scene.id} className="wt-text">{scene.caption}</p>
        {scene.detail && <p className="wt-detail">{scene.detail}</p>}
      </div>

      <footer className="wt-controls">
        <button type="button" className="wt-icon" data-wide={reduced || undefined} onClick={back} disabled={index === 0} aria-label="Previous scene">
          <ChevronLeft size={24} aria-hidden="true" />{reduced && <span>Back</span>}
        </button>
        {!reduced && !last && (
          <button type="button" className="wt-icon" onClick={() => setPlaying((now) => !now)} aria-label={playing ? "Pause" : "Play"}>
            {playing ? <Pause size={22} aria-hidden="true" /> : <Play size={22} aria-hidden="true" />}
          </button>
        )}
        {last ? (
          <button type="button" className="survivor-button wt-go" onClick={onClose}>Let’s go</button>
        ) : (
          <button type="button" className="wt-icon" data-wide={reduced || undefined} onClick={next} aria-label="Next scene">
            {reduced && <span>Next</span>}<ChevronRight size={24} aria-hidden="true" />
          </button>
        )}
      </footer>
    </div>,
    document.body,
  );
}
