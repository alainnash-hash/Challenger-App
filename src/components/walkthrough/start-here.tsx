"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { ChevronRight, Play, X } from "lucide-react";
import { markAutoOpened, readSeen, shouldAutoOpen, writeSeen, type Seen } from "@/lib/domain/walkthrough";
// The player and its seven scenes only download when someone opens it (speed pass, 7 Dec).
const WalkthroughPlayer = dynamic(() => import("./walkthrough-player").then((module) => module.WalkthroughPlayer), { ssr: false });

// "Start here" at the top of Home: shown until the member has watched the walkthrough once or put the card
// away (remembered on this phone only). If the phone's storage is blocked we can't know, so it shows.
// It stays reachable afterwards from You ("How Summer Survivor works").
const listeners = new Set<() => void>();
// Used when storage is blocked, so "hide" still works until the page is reloaded.
let remembered: Seen = null;
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  window.addEventListener("storage", notify);
  return () => { listeners.delete(notify); window.removeEventListener("storage", notify); };
};
const shown = () => (readSeen() ?? remembered) === null;
// The server and the first paint show nothing; the card appears once the phone has been asked.
const serverShown = () => false;
// The longest the opening water can stay on screen (intro.tsx: 7 s cap plus the fade), so the walkthrough never waits forever.
const INTRO_WAIT_MS = 8000;

// The first Home after joining opens the walkthrough by itself (see shouldAutoOpen), once the opening water has
// gone (intro.tsx marks <html data-intro="seen">), so the two never sit on top of each other.
function useAutoOpen(open: () => void) {
  useEffect(() => {
    if (!shouldAutoOpen()) return;
    const root = document.documentElement;
    let done = false;
    const go = () => { if (done) return; done = true; observer.disconnect(); window.clearTimeout(cap); markAutoOpened(); open(); };
    const observer = new MutationObserver(() => { if (root.dataset.intro === "seen") go(); });
    const cap = window.setTimeout(go, INTRO_WAIT_MS);
    if (root.dataset.intro === "seen") go();
    else observer.observe(root, { attributes: true, attributeFilter: ["data-intro"] });
    return () => { done = true; observer.disconnect(); window.clearTimeout(cap); };
  }, [open]);
}

export function StartHereCard() {
  const show = useSyncExternalStore(subscribe, shown, serverShown);
  const [open, setOpen] = useState(false);
  const openPlayer = useCallback(() => setOpen(true), []);
  useAutoOpen(openPlayer);

  function dismiss() {
    remembered = "dismissed";
    writeSeen("dismissed");
    listeners.forEach((notify) => notify());
  }
  // The player saves "watched" when it reaches the end; the card follows (even if storage is blocked).
  const watched = () => { remembered = "seen"; listeners.forEach((notify) => notify()); };

  return (
    <>
      {show && (
        <section className="wt-start" aria-labelledby="wt-start-title">
          <button type="button" className="wt-start-main" onClick={() => setOpen(true)} aria-haspopup="dialog">
            <span className="wt-start-play" aria-hidden="true"><Play size={22} /></span>
            <span className="wt-start-copy">
              <span id="wt-start-title" className="wt-start-title">Start here</span>
              <span className="wt-start-sub">How Summer Survivor works · about a minute</span>
            </span>
          </button>
          <button type="button" className="wt-start-dismiss" onClick={dismiss} aria-label="Hide Start here"><X size={18} aria-hidden="true" /></button>
        </section>
      )}
      {open && <WalkthroughPlayer onClose={() => setOpen(false)} onWatched={watched} />}
    </>
  );
}

// On You: the same walkthrough, any time.
export function HowItWorksButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="you-account wt-you-button" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span>How Summer Survivor works</span><ChevronRight size={20} aria-hidden="true" />
      </button>
      {open && <WalkthroughPlayer onClose={() => setOpen(false)} />}
    </>
  );
}
