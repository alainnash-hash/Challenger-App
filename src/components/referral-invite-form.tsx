"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// The friend's details (Bring a friend v2, 17 Dec). The thank-you is the same whatever the server did with them.
const FIELD_ERRORS: Record<string, string> = {
  firstName: "Enter your first name, using letters only.",
  lastName: "Enter your last name, using letters only.",
  email: "Enter a valid email address.",
  mobile: "Enter an Australian mobile number.",
  consent: "Tick the box so Asset can contact you.",
  code: "This invite link isn’t valid.",
};

export function ReferralInviteForm({ code }: { code: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [thanked, setThanked] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    const body = {
      code, firstName: text("firstName"), lastName: text("lastName"), email: text("email"), mobile: text("mobile"),
      consent: form.get("consent") === "on", website: text("website"),
    };
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/referral-invite", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      if (response.ok) { setThanked(body.firstName.trim()); return; }
      const answer = await response.json().catch(() => ({})) as { field?: string };
      setError(response.status === 400 ? FIELD_ERRORS[answer.field ?? ""] ?? "Check your details and try again."
        : response.status === 429 ? "Please wait a few minutes and try again."
          : "Something went wrong. Please try again.");
    } catch {
      setError("Something went wrong. Please try again.");
    } finally {
      setPending(false);
    }
  }

  if (thanked !== null) {
    return <p role="status" className="auth-card invite-thanks">Thanks, {thanked}. Someone from Asset will be in touch about joining.</p>;
  }
  return (
    <form className="auth-card" aria-label="Your details" onSubmit={submit} aria-busy={pending} noValidate={false}>
      <div className="invite-names">
        <div className="invite-field">
          <Label htmlFor="invite-first">First name</Label>
          <Input id="invite-first" name="firstName" required maxLength={40} autoComplete="given-name" autoCapitalize="words" className="auth-input" />
        </div>
        <div className="invite-field">
          <Label htmlFor="invite-last">Last name</Label>
          <Input id="invite-last" name="lastName" required maxLength={40} autoComplete="family-name" autoCapitalize="words" className="auth-input" />
        </div>
      </div>
      <div className="invite-field">
        <Label htmlFor="invite-email">Email</Label>
        <Input id="invite-email" name="email" type="email" inputMode="email" required maxLength={254} autoComplete="email" className="auth-input" />
      </div>
      <div className="invite-field">
        <Label htmlFor="invite-mobile">Mobile</Label>
        <Input id="invite-mobile" name="mobile" type="tel" inputMode="tel" required maxLength={20} autoComplete="tel" placeholder="04xx xxx xxx" className="auth-input" />
      </div>
      {/* People never see this field; a bot that fills it is thanked and nothing is kept. */}
      <div className="invite-trap" aria-hidden="true">
        <label htmlFor="invite-website">Website</label>
        <input id="invite-website" name="website" tabIndex={-1} autoComplete="off" />
      </div>
      <label className="invite-consent" htmlFor="invite-consent">
        <input id="invite-consent" name="consent" type="checkbox" required />
        <span>Asset can contact me about joining.</span>
      </label>
      {error && <p role="alert" className="auth-error">{error}</p>}
      <Button type="submit" className="auth-button" disabled={pending}>{pending ? "Sending…" : "Send my details"}</Button>
      <p className="auth-help">
        We use your details only to get in touch about joining. See our <Link href="/privacy">Privacy Policy</Link>.
      </p>
    </form>
  );
}
