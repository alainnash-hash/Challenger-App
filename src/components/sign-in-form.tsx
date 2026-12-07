"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CodeBoxes } from "@/components/code-boxes";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SIGN_IN_CODE_LENGTH, signInCodeSchema, signInEmailSchema } from "@/lib/domain/auth";

// /join in three screens (Evan via Nash, 7 Dec: "just 1 click to join the summer
// survivor ... then add email. then code. then gets in immediately", and the
// code as separate boxes):
//   1. Join Summer Survivor: one button. ("Just sign in" skips the joining.)
//   2. Email: asks /api/auth/email for a code (its rate limits and Security Watch
//      events are unchanged).
//   3. Code: one box per digit; a full code submits itself. After /api/auth/verify
//      the member joins the running season through the existing join action
//      (/api/survivor/join, idempotent) and lands on Home with "You're in". A
//      member not linked yet lands on Account as before (link or wait for
//      reception). The leaderboard stays opt-in: joining never shows anyone on it.
// The code is typed into this page, so sign-in finishes in the app the member is
// using, not in whichever browser their email app opens.

type Step = "start" | "email" | "code";
// The same address can't get another code sooner from Supabase (its per-email
// minimum; a request sooner answers 429), so the button counts down instead of
// failing. Our own limit is 3 codes per 15 minutes per address.
export const RESEND_SECONDS = 60;

// Where to land after a verified code. joining: the member pressed "Join".
export async function landingAfterSignIn(joining: boolean): Promise<string> {
  if (!joining) return "/account";
  try {
    const response = await fetch("/api/survivor/join", {
      method: "POST", headers: { Accept: "application/json" }, credentials: "same-origin", body: new FormData(),
    });
    const { outcome } = (await response.json()) as { outcome?: unknown };
    if (outcome === "joined" || outcome === "already") return "/?survivor=joined";
    // Home explains these (the season hasn't started; membership not current).
    if (outcome === "not_running" || outcome === "not_current") return `/?survivor=${outcome}`;
  } catch { /* fall through: Account is where signing in always landed */ }
  // not_linked (pending), or the join didn't go through: Account, as before. The
  // Join button on Home is still there.
  return "/account";
}

export function SignInForm({ enabled, initialStep = "start" }: { enabled: boolean; initialStep?: Step }) {
  const [step, setStep] = useState<Step>(initialStep);
  const [joining, setJoining] = useState(initialStep === "start");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState("");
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
    try {
      const response = await post("/api/auth/email", input.data);
      if (response.ok) {
        if (sentTo) setNotice("A new code is on its way.");
        setSentTo(input.data.email);
        setEmail("");
        setCode("");
        setWait(RESEND_SECONDS);
        setStep("code");
      } else if (response.status === 429) setError("Please wait before requesting another code.");
      else setError("Sign-in is unavailable. Please try again later.");
    } catch {
      setError("We couldn’t connect. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  async function submitEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!enabled || pending) return;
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
        window.location.assign(await landingAfterSignIn(joining));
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

  const go = (to: Step) => { setStep(to); setError(""); setNotice(""); setCode(""); };

  if (step === "start") return (
    <div className="join-step" data-step="start">
      <header className="join-glass-header">
        <h1 id="join-heading" ref={heading} tabIndex={-1}>Join Summer Survivor</h1>
        <p>6 weeks, 7 Dec – 17 Jan. Train, tick off missions and win the Survivor singlet.</p>
      </header>
      {!enabled && <p role="status" className="auth-copy">Sign-in isn’t available yet. Please try again later.</p>}
      <Button type="button" className="auth-button join-cta" disabled={!enabled} onClick={() => { setJoining(true); go("email"); }}>
        Join Summer Survivor
      </Button>
      <Button type="button" variant="ghost" className="auth-button join-secondary" disabled={!enabled} onClick={() => { setJoining(false); go("email"); }}>
        Already joined? Just sign in
      </Button>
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
        required maxLength={254} placeholder="you@example.com" value={email} onChange={(event) => setEmail(event.target.value)}
        aria-invalid={Boolean(error)} aria-describedby={error ? "sign-in-help sign-in-error" : "sign-in-help"}
        className="auth-input" disabled={!enabled || pending} />
      <p id="sign-in-help" className="auth-help">Use the email the gym has for you.</p>
      {!enabled && <p role="status" className="auth-copy">Sign-in isn’t available yet. Please try again later.</p>}
      {error && <p id="sign-in-error" role="alert" className="auth-error">{error}</p>}
      <Button type="submit" className="auth-button" disabled={!enabled || pending}>{pending ? "Sending…" : "Email me a code"}</Button>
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
        <p role="status" aria-live="polite">{notice || "If this address is registered with the gym, a code is on its way to it."}</p>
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
