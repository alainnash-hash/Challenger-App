"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { recoveryWords } from "@/lib/domain/recovery";

// The QR page for a member who is signed in but not linked to their membership yet: link (the Account page's own
// link, by script, as the join does), then the page opens again and logs. A link only reception can make goes to
// Account with the reason.
export function RecoveryLinkFirst() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function link() {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/account/link", { method: "POST", credentials: "same-origin", headers: { Accept: "application/json" } });
      const outcome = ((await response.json()) as { outcome?: unknown }).outcome;
      // Linked: this page again, from the server, now logs it.
      if (outcome === "linked") { router.refresh(); setBusy(false); return; }
      if (typeof outcome === "string" && /^[a-z_]{1,20}$/.test(outcome)) { router.push(`/account?link=${outcome}`); return; }
      setError(recoveryWords.failed);
    } catch {
      setError("We couldn’t connect. Check your connection and try again.");
    }
    setBusy(false);
  }
  return (
    <section className="recovery-log recovery-log-page" aria-labelledby="recovery-link">
      <div className="recovery-log-copy">
        <h2 id="recovery-link">Link your membership first</h2>
        <p>{recoveryWords.notLinked}</p>
      </div>
      {error && <p role="alert" className="recovery-log-error">{error}</p>}
      <button type="button" className="recovery-log-tap" onClick={link} disabled={busy}>{busy ? "Linking…" : "Link my membership"}</button>
      <Link className="recovery-log-link" href="/account" prefetch={false}>Open your account</Link>
    </section>
  );
}
