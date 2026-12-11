"use client";

import Image from "next/image";
import { useEffect, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { SignInForm, type Step } from "@/components/sign-in-form";
import type { WelcomeCopy } from "@/config/welcome";

// The welcome splash, the front door for anyone signed out (Nash, 7 Dec). In order: the green glow comes up; the "A"
// mark and wordmark appear near the middle; the logo glides up; Join and Log in slide up on the same background (no
// card); then the two lines type in letter by letter.
// CSS does all the moving (globals.css, "Welcome splash"): only transform, opacity and filter, and every
// element is in place from the first paint, so nothing shifts and screen readers get everything at once.
// Later visits play a 1.2 s version (WELCOME_SEEN_KEY, set before first paint by welcomeGate); a tap skips to the
// end; reduced motion gets a plain fade.

export const WELCOME_SEEN_KEY = "ahp_welcome_seen";
// Before first paint: a phone that has seen the splash gets the short version, with no flash of the long one.
export const welcomeGate = `try{if(localStorage.getItem("${WELCOME_SEEN_KEY}")!==null)document.documentElement.dataset.welcome="short"}catch(e){}`;
const FULL_MS = 1200;
// False in the server HTML and until the page's scripts have taken over, then true.
const noSubscribe = () => () => {};
const useReady = () => useSyncExternalStore(noSubscribe, () => true, () => false);
const SHORT_MS = 1200;

export function WelcomeSplash({ copy, enabled, initialStep, notice, startNotice, returnTo }: {
  copy: WelcomeCopy;
  enabled: boolean;
  initialStep?: "start" | "email";
  notice?: ReactNode;
  // Shown on the first screen only, gone once Join or Log in is tapped (Nash, 7 Dec: not on the email screen).
  startNotice?: ReactNode;
  // Where to go once signed in, when the visitor came from a page that needs a session (the recovery room QR).
  returnTo?: "/recovery";
}) {
  const [skipped, setSkipped] = useState(false);
  // The buttons take taps only once they work: a tap before then would do nothing at all.
  const ready = useReady();
  const [step, setStep] = useState<Step>(initialStep ?? "start");
  // Leaving the first screen ends the opening for good: coming Back shows the buttons straight away.
  const onStep = (to: Step) => { setStep(to); if (to !== "start") setSkipped(true); };

  useEffect(() => {
    try { localStorage.setItem(WELCOME_SEEN_KEY, "1"); } catch { /* private mode: the long one plays again */ }
    const short = document.documentElement.dataset.welcome === "short"
      || (typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    // Once the buttons are in, focus goes to the main one (unless the member has already moved it).
    const timer = window.setTimeout(() => {
      if (document.activeElement && document.activeElement !== document.body) return;
      document.querySelector<HTMLButtonElement>(".welcome .join-cta")?.focus({ preventScroll: true });
    }, short ? SHORT_MS : FULL_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <main id="main-content" className="welcome" data-step={step} data-ready={ready || undefined} data-skipped={skipped || step !== "start" || undefined} tabIndex={-1}
      // On the finished tap, not the finger going down: skipping snaps the sliding buttons into place, and a button
      // that moved out from under the finger would lose its tap.
      onClick={() => setSkipped(true)}>
      <div className="welcome-glow" aria-hidden="true" />
      <div className="welcome-column">
        <div className="welcome-hero">
          <div className="welcome-logo">
            <span className="welcome-mark">
              <Image src="/welcome/mark.png" alt="Asset Health & Performance" width={218} height={249} priority />
            </span>
            <Image className="welcome-wordmark" src="/welcome/wordmark.png" alt="" width={480} height={71} priority />
          </div>
          <h1 className="welcome-title">
            <span className="sr-only">{copy.lines.map((line) => line.map((part) => part.text).join("")).join(" ")}</span>
            <TypedLines lines={copy.lines} />
          </h1>
        </div>
        <section className="join-glass welcome-bottom" aria-label="Join or log in">
          {notice}
          {step === "start" && startNotice}
          <SignInForm enabled={enabled} initialStep={initialStep} joinLabel={copy.join} onStep={onStep} returnTo={returnTo} />
        </section>
      </div>
    </main>
  );
}

// The two lines, one span per letter, each with its place in the order (--i) so CSS can type them in. Words stay
// whole (no break mid-word). Hidden from screen readers, which read the plain sentence above instead.
function TypedLines({ lines }: { lines: WelcomeCopy["lines"] }) {
  let at = 0;
  const letters = (text: string) => text.split(/( )/).filter(Boolean).map((word, w) => word === " " ? " " : (
    <span key={w} className="welcome-word">
      {[...word].map((char, c) => <span key={c} className="welcome-char" style={{ "--i": at++ } as CSSProperties}>{char}</span>)}
    </span>
  ));
  return (
    <span aria-hidden="true" className="welcome-typed">
      {lines.map((line, index) => (
        <span key={index} className="welcome-line">
          {line.map((part, p) => part.accent ? <em key={p}>{letters(part.text)}</em> : <span key={p}>{letters(part.text)}</span>)}
        </span>
      ))}
    </span>
  );
}
