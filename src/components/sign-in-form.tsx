"use client";

import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { signInEmailSchema } from "@/lib/domain/auth";

export function SignInForm({ enabled }: { enabled: boolean }) {
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!enabled || pending) return;
    const input = signInEmailSchema.safeParse({ email });
    if (!input.success) { setError("Enter a valid email address."); return; }
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/auth/email", {
        method: "POST", headers: { "Content-Type": "application/json" },
        credentials: "same-origin", body: JSON.stringify(input.data),
      });
      if (response.ok) { setEmail(""); setSent(true); }
      else if (response.status === 429) setError("Please wait before requesting another sign-in link.");
      else setError("Email sign-in is unavailable. Please try again later.");
    } catch {
      setError("We couldn’t connect. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }

  if (sent) return (
    <section className="auth-card" aria-labelledby="check-email-heading">
      <div role="status" aria-live="polite">
        <h2 id="check-email-heading" className="auth-subheading">Check your email</h2>
        <p className="auth-copy">If this address can receive a sign-in link, it’s on its way.</p>
        <p className="auth-copy">Open the link in this browser to finish signing in.</p>
      </div>
      <Button type="button" variant="outline" className="auth-button" onClick={() => { setSent(false); setError(""); }}>Use another email</Button>
    </section>
  );

  return (
    <form className="auth-card" onSubmit={submit} aria-busy={pending}>
      <Label htmlFor="sign-in-email">Email address</Label>
      <Input id="sign-in-email" name="email" type="email" inputMode="email" autoComplete="email"
        required maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)}
        aria-invalid={Boolean(error)} aria-describedby={error ? "sign-in-help sign-in-error" : "sign-in-help"}
        className="auth-input" disabled={!enabled || pending} />
      <p id="sign-in-help" className="auth-help">We’ll email you a sign-in link. No password needed.</p>
      {!enabled && <p role="status" className="auth-copy">Email sign-in isn’t available yet. Please try again later.</p>}
      {error && <p id="sign-in-error" role="alert" className="auth-error">{error}</p>}
      <Button type="submit" className="auth-button" disabled={!enabled || pending}>{pending ? "Sending…" : "Email me a sign-in link"}</Button>
    </form>
  );
}
