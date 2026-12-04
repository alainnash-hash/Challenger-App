"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signInCodeSchema, signInEmailSchema } from "@/lib/domain/auth";

// Two steps: email address, then the code that arrives by email (6 to 8 digits;
// the hosted project sends 8). The
// code is typed into this page, so sign-in finishes in the app the member is
// using, not in whichever browser their email app opens.
export function SignInForm({ enabled }: { enabled: boolean }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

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

  async function submitCode(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const input = signInCodeSchema.safeParse({ email: sentTo, code: code.replace(/\s/g, "") });
    if (!input.success) { setError("Enter the code from your email."); return; }
    setPending(true);
    setError("");
    setNotice("");
    try {
      const response = await post("/api/auth/verify", input.data);
      // The session cookies are already set, so the account page renders signed in.
      // A full page load, so nothing a previous member left in the app's page
      // cache can show after signing in on a shared phone (Jimmy, 4 Dec).
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a full load is the point here
      if (response.ok) { window.location.assign("/account"); return; }
      const reason = response.status === 400 ? "That code didn’t work. Check it, or request a new one."
        : response.status === 429 ? "Too many tries. Request a new code in 15 minutes."
        : "Sign-in is unavailable. Please try again later.";
      setError(reason);
    } catch {
      setError("We couldn’t connect. Check your connection and try again.");
    }
    setPending(false);
  }

  if (sentTo) return (
    <form className="auth-card" onSubmit={submitCode} aria-busy={pending} aria-labelledby="enter-code-heading">
      <div role="status" aria-live="polite">
        <h2 id="enter-code-heading" className="auth-subheading">Enter your code</h2>
        <p className="auth-copy">If this address is registered with the gym, a sign-in code is on its way to it.</p>
        {notice && <p className="auth-copy">{notice}</p>}
      </div>
      <Label htmlFor="sign-in-code">Sign-in code</Label>
      <Input id="sign-in-code" name="code" type="text" inputMode="numeric" autoComplete="one-time-code"
        pattern="[0-9 ]*" maxLength={10} required value={code} onChange={(event) => setCode(event.target.value)}
        aria-invalid={Boolean(error)} aria-describedby={error ? "sign-in-code-error" : undefined}
        className="auth-input auth-code-input" disabled={pending} autoFocus />
      {error && <p id="sign-in-code-error" role="alert" className="auth-error">{error}</p>}
      <Button type="submit" className="auth-button" disabled={pending}>{pending ? "Checking…" : "Sign in"}</Button>
      <div className="auth-actions">
        <Button type="button" variant="outline" className="auth-button" disabled={pending} onClick={() => requestCode(sentTo)}>Send a new code</Button>
        <Button type="button" variant="ghost" className="auth-button" disabled={pending}
          onClick={() => { setSentTo(""); setCode(""); setError(""); setNotice(""); }}>Use another email</Button>
      </div>
    </form>
  );

  return (
    <form className="auth-card" onSubmit={submitEmail} aria-busy={pending}>
      <Label htmlFor="sign-in-email">Email address</Label>
      <Input id="sign-in-email" name="email" type="email" inputMode="email" autoComplete="email"
        required maxLength={254} placeholder="you@example.com" value={email} onChange={(event) => setEmail(event.target.value)}
        aria-invalid={Boolean(error)} aria-describedby={error ? "sign-in-help sign-in-error" : "sign-in-help"}
        className="auth-input" disabled={!enabled || pending} />
      <p id="sign-in-help" className="auth-help">Use the email the gym has for you. We’ll send a sign-in code, no password needed.</p>
      {!enabled && <p role="status" className="auth-copy">Sign-in isn’t available yet. Please try again later.</p>}
      {error && <p id="sign-in-error" role="alert" className="auth-error">{error}</p>}
      <Button type="submit" className="auth-button" disabled={!enabled || pending}>{pending ? "Sending…" : "Email me a code"}</Button>
    </form>
  );
}
