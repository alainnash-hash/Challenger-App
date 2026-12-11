"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { flushSync } from "react-dom";
import Link from "next/link";
import { BoardOptIn } from "@/components/board-opt-in";
import { CodeBoxes } from "@/components/code-boxes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SIGN_IN_CODE_LENGTH, signInCodeSchema, signInEmailSchema } from "@/lib/domain/auth";

// /join in three screens (Evan via Nash, 7 Dec: "just 1 click to join the summer
// survivor ... then add email. then code. then gets in immediately", and the
// code as separate boxes):
//   1. The welcome splash's two buttons (Nash, 7 Dec): Join, or "I'm already a member, log in" (no joining).
//   2. Email: asks /api/auth/email for a code (its rate limits and Security Watch
//      events are unchanged).
//   3. Code: one box per digit; a full code submits itself. After /api/auth/verify
//      the member joins the running season through the existing join action
//      (/api/survivor/join, idempotent) and lands on Home with "You're in". A
//      member not linked yet lands on Account as before (link or wait for
//      reception). Joining asks "Show me on the gym board & TV", pre-ticked.
// The code is typed into this page, so sign-in finishes in the app the member is
// using, not in whichever browser their email app opens.

export type Step = "start" | "email" | "code";
// The same address can't get another code sooner from Supabase (its per-email
// minimum; a request sooner answers 429), so the button counts down instead of
// failing. The app also caps code requests per email.
export const RESEND_SECONDS = 60;

// Where to land after a verified code. joining: the member pressed "Join"; board: their "Show me on the gym board
// & TV" tick (pre-ticked; sent as the join form would).
// A first sign-in isn't linked to its membership yet, so the join says not_linked: link them (the Account page's own
// link, by script), then join again (Nash, 10 Dec: "automatic they scan and get in"). A link only reception can make
// lands on Account with the reason.
const LINK_REASONS = new Set(["email_taken", "none", "several", "inactive", "unavailable", "limited", "reverify", "not_configured"]);
async function answer(path: string, body?: FormData): Promise<unknown> {
  const response = await fetch(path, { method: "POST", headers: { Accept: "application/json" }, credentials: "same-origin", ...(body ? { body } : {}) });
  return ((await response.json()) as { outcome?: unknown }).outcome;
}
export async function landingAfterSignIn(joining: boolean, board = true): Promise<string> {
  if (!joining) return "/account";
  try {
    const join = () => {
      const body = new FormData();
      body.set("board_asked", "1");
      if (board) body.set("board", "1");
      return answer("/api/survivor/join", body);
    };
    let outcome = await join();
    if (outcome === "not_linked") {
      const linked = await answer("/api/account/link");
      if (linked !== "linked") return typeof linked === "string" && LINK_REASONS.has(linked) ? `/account?link=${linked}` : "/account";
      outcome = await join();
    }
    if (outcome === "joined" || outcome === "already") return "/?survivor=joined";
    // Home explains these (the season hasn't started; membership not current).
    if (outcome === "not_running" || outcome === "not_current") return `/?survivor=${outcome}`;
  } catch { /* fall through: Account is where signing in always landed */ }
  // not_linked (pending), or the join didn't go through: Account, as before. The
  // Join button on Home is still there.
  return "/account";
}

// The first screen sits at the bottom of the welcome splash, so it is just the two buttons and the terms line; the
// splash's own heading says the rest. joinLabel follows the season (src/config/welcome.ts).
// A change of screen plays as a page transition where the phone has them (globals.css, "Welcome
// steps"): the screen going out slides down, the next one slides up and the logo glides to its new place. onStep
// tells the splash which screen is showing, inside the same update, so both change in one frame.
export function SignInForm({ enabled, initialStep = "start", joinLabel = "Join Summer Survivor", onStep, returnTo }: {
  enabled: boolean; initialStep?: Step; joinLabel?: string; onStep?: (step: Step) => void;
  // The recovery room QR: back to its page once signed in (after joining, when Join was pressed). That page links a
  // member who isn't linked yet.
  returnTo?: "/recovery";
}) {
  const [step, setStep] = useState<Step>(initialStep);
  const [joining, setJoining] = useState(initialStep === "start");
  const [board, setBoard] = useState(true);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [recoveryEmail, setRecoveryEmail] = useState("");
  const [usingExistingCode, setUsingExistingCode] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [wait, setWait] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // A new screen moves focus to its heading (the code screen to its first box),
  // but not on the first paint: the page itself starts at the top.
  useEffect(() => {
    if (moved.current && step !== "code") heading.current?.focus();
    moved.current = true;
  }, [step]);
  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait((left) => left - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  async function post(path: string, body: unknown) {
    return fetch(path, {
      method: "POST", headers: { "Content-Type": "application/json" },
      credentials: "same-origin", body: JSON.stringify(body),
    });
  }

  async function requestCode(address: string) {
    const input = signInEmailSchema.safeParse({ email: address });
    if (!input.success) { setError("Enter a valid email address."); return; }
    setPending(true);
    setError("");
    setNotice("");
    setRecoveryEmail("");
    try {
      const response = await post("/api/auth/email", input.data);
      if (response.ok) {
        if (sentTo) setNotice("A new code is on its way.");
        enterCode(input.data.email, false);
      } else if (response.status === 429) {
        setError("Please wait before requesting another code.");
        if (step === "email") setRecoveryEmail(input.data.email);
        setWait(RESEND_SECONDS);
      }
      // The gym has no such email, so no code was sent (Nash, 10 Dec).
      else if (response.status === 404) setError("We can’t find that email at AHP. Use the email you gave the gym, or ask at the desk.");
      else setError("Sign-in is unavailable. Please try again later.");
    } catch {
      setError("We couldn’t connect. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  function enterCode(address: string, existingCode: boolean) {
    show("code", () => {
      setSentTo(address);
      setUsingExistingCode(existingCode);
      setRecoveryEmail("");
      setEmail("");
      setCode("");
      setError("");
      setWait(RESEND_SECONDS);
      setStep("code");
    });
  }

  async function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!enabled || pending || wait > 0) return;
    await requestCode(email);
  }

  async function checkCode(value: string) {
    if (pending) return;
    const input = signInCodeSchema.safeParse({ email: sentTo, code: value });
    if (!input.success || value.length !== SIGN_IN_CODE_LENGTH) { setError(`Enter the ${SIGN_IN_CODE_LENGTH}-digit code from your email.`); return; }
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await post("/api/auth/verify", input.data);
      if (response.ok) {
        // The session cookies are already set. A full page load, so nothing a
        // previous member left in the app's page cache can show after signing
        // in on a shared phone (Jimmy, 4 Dec).
        const landing = await landingAfterSignIn(joining, board);
        window.location.assign(returnTo ?? landing);
        return;
      }
      setError(response.status === 400 ? "That code didn’t work. Check it, or send a new one."
        : response.status === 429 ? "Too many tries. Send a new code in 15 minutes."
        : "Sign-in is unavailable. Please try again later.");
      setCode("");
    } catch {
      setError("We couldn’t connect. Check your connection and try again.");
    }
    setPending(false);
  }

  function show(to: Step, update: () => void) {
    const change = () => { update(); onStep?.(to); };
    const animate = to !== step && typeof document.startViewTransition === "function"
      && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (animate) document.startViewTransition(() => flushSync(change));
    else change();
  }
  const go = (to: Step) => show(to, () => { setStep(to); setError(""); setNotice(""); setCode(""); setRecoveryEmail(""); setWait(0); });

  if (step === "start") return (
    <div className="join-step welcome-actions" data-step="start">
      <h2 id="join-heading" className="sr-only" ref={heading} tabIndex={-1}>Join or log in</h2>
      {!enabled && <p role="status" className="auth-copy">Sign-in isn’t available yet. Please try again later.</p>}
      <Button type="button" className="auth-button join-cta" disabled={!enabled} onClick={() => { setJoining(true); go("email"); }}>
        {joinLabel}
      </Button>
      <Button type="button" variant="ghost" className="auth-button join-secondary" disabled={!enabled} onClick={() => { setJoining(false); go("email"); }}>
        I’m already a member, log in
      </Button>
      <p className="welcome-terms">
        By continuing you agree to our <Link href="/terms">Terms</Link> and <Link href="/privacy">Privacy Policy</Link>.
      </p>
    </div>
  );

  if (step === "email") return (
    <form className="auth-card join-step" data-step="email" onSubmit={submitEmail} aria-busy={pending} aria-labelledby="join-heading">
      <header className="join-glass-header">
        <h1 id="join-heading" ref={heading} tabIndex={-1}>{joining ? "Your email" : "Sign in"}</h1>
        <p>{joining ? "We’ll email you a code to join. No password needed." : "Your gym. Your progress. Your rewards."}</p>
      </header>
      <Label htmlFor="sign-in-email">Email address</Label>
      <Input id="sign-in-email" name="email" type="email" inputMode="email" autoComplete="email"
        required maxLength={254} placeholder="you@example.com" value={email} onChange={(event) => {
          setEmail(event.target.value);
          if (recoveryEmail) { setRecoveryEmail(""); setError(""); setWait(0); }
        }}
        aria-invalid={Boolean(error && !recoveryEmail)} aria-describedby={error ? "sign-in-help sign-in-error" : "sign-in-help"}
        className="auth-input" disabled={!enabled || pending} />
      <p id="sign-in-help" className="auth-help">Use the email the gym has for you.</p>
      {joining && <BoardOptIn checked={board} onChange={setBoard} />}
      {!enabled && <p role="status" className="auth-copy">Sign-in isn’t available yet. Please try again later.</p>}
      {error && <p id="sign-in-error" role="alert" className="auth-error">{error}</p>}
      <Button type="submit" className="auth-button" disabled={!enabled || pending || wait > 0}>
        {pending ? "Sending…" : wait > 0 ? `Try again in ${wait}s` : "Email me a code"}
      </Button>
      {recoveryEmail && (
        <Button type="button" variant="outline" className="auth-button" disabled={!enabled || pending} onClick={() => enterCode(recoveryEmail, true)}>
          Enter an existing code
        </Button>
      )}
      {initialStep === "start" && (
        <Button type="button" variant="ghost" className="auth-button" disabled={pending} onClick={() => go("start")}>Back</Button>
      )}
    </form>
  );

  const minutes = `${Math.floor(wait / 60)}:${String(wait % 60).padStart(2, "0")}`;
  return (
    <form className="auth-card join-step" data-step="code" aria-busy={pending} aria-labelledby="join-heading"
      onSubmit={(event) => { event.preventDefault(); void checkCode(code); }}>
      <header className="join-glass-header">
        <h1 id="join-heading" tabIndex={-1}>Enter your code</h1>
        <p role="status" aria-live="polite">{notice || (usingExistingCode
          ? "Use the latest code from your email."
          : "If this address is registered with the gym, a code is on its way to it.")}</p>
      </header>
      <p id="sign-in-code-label" className="code-boxes-label">Sign-in code ({SIGN_IN_CODE_LENGTH} digits)</p>
      <CodeBoxes length={SIGN_IN_CODE_LENGTH} value={code} onChange={(next) => { setCode(next); if (error) setError(""); }}
        onComplete={(full) => void checkCode(full)} disabled={pending} invalid={Boolean(error)}
        labelledBy="sign-in-code-label" describedBy={error ? "sign-in-code-error" : undefined} />
      {error && <p id="sign-in-code-error" role="alert" className="auth-error">{error}</p>}
      <Button type="submit" className="auth-button" disabled={pending || code.length !== SIGN_IN_CODE_LENGTH}>
        {pending ? "Checking…" : joining ? "Join" : "Sign in"}
      </Button>
      <div className="auth-actions">
        <Button type="button" variant="outline" className="auth-button" disabled={pending || wait > 0} onClick={() => requestCode(sentTo)}>
          {wait > 0 ? `Resend code in ${minutes}` : "Resend code"}
        </Button>
        <Button type="button" variant="ghost" className="auth-button" disabled={pending} onClick={() => { setSentTo(""); go("email"); }}>Use another email</Button>
      </div>
    </form>
  );
}
