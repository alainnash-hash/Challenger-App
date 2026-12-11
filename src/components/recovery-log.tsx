"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Droplet } from "lucide-react";
import { pointsLine, recoveryWords } from "@/lib/domain/recovery";

// "I used the recovery room today" (Nash, 8 and 11 Dec): on Home as a tap, and on the QR poster's page (/recovery),
// which logs as soon as it opens. Logged shows it's done for today with an Undo (the member's own, until midnight).
// Shown only to members whose plan has the Recovery Room (the page decides; the database checks again).
// A log or an undo that went through refreshes the page's server data, so Home's points, this week's ring and day dots
// and the "Try the recovery room" card catch up (QA, 11 Dec: they stayed stale until a reload).
type View =
  | { kind: "open" }
  | { kind: "busy"; doing: "log" | "undo" }
  | { kind: "logged"; points: number | null; already: boolean }
  | { kind: "refused"; reason: "not_eligible" | "staff" | "not_linked" | "signed_out" };

async function send(path: string, body: unknown) {
  const response = await fetch(path, {
    method: "POST", credentials: "same-origin",
    headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body),
  });
  let data: { result?: unknown; points?: unknown; error?: unknown } = {};
  try { data = await response.json(); } catch { /* an empty or broken answer is a failure below */ }
  return { status: response.status, data };
}

const refusal = { not_eligible: recoveryWords.notEligible, staff: recoveryWords.staff, not_linked: recoveryWords.notLinked, signed_out: "You’ve been signed out. Sign in again to log it." };

export function RecoveryLog({ initial, source, look }: { initial: "open" | "logged"; source: "app" | "qr"; look: "home" | "page" }) {
  const [view, setView] = useState<View>(initial === "logged" ? { kind: "logged", points: null, already: look === "page" } : { kind: "open" });
  const [error, setError] = useState("");
  const started = useRef(false);
  const router = useRouter();
  const saved = (next: View) => { setView(next); router.refresh(); };

  async function log() {
    setError("");
    setView({ kind: "busy", doing: "log" });
    try {
      const { status, data } = await send("/api/recovery/log", { source });
      if (status === 200 && data.result === "logged") return saved({ kind: "logged", points: typeof data.points === "number" ? data.points : null, already: false });
      if (status === 200 && data.result === "already") return saved({ kind: "logged", points: null, already: true });
      if (status === 401) return setView({ kind: "refused", reason: "signed_out" });
      if (status === 403 && (data.error === "not_eligible" || data.error === "staff" || data.error === "not_linked")) return setView({ kind: "refused", reason: data.error });
      setError(status === 429 ? "Too many taps. Please wait a minute and try again." : recoveryWords.failed);
    } catch {
      setError("We couldn’t connect. Check your connection and try again.");
    }
    setView({ kind: "open" });
  }

  async function undo() {
    setError("");
    setView({ kind: "busy", doing: "undo" });
    try {
      const { status, data } = await send("/api/recovery/undo", {});
      if (status === 200 && (data.result === "removed" || data.result === "none")) return saved({ kind: "open" });
      if (status === 401) return setView({ kind: "refused", reason: "signed_out" });
      setError(status === 429 ? "Too many taps. Please wait a minute and try again." : recoveryWords.failed);
    } catch {
      setError("We couldn’t connect. Check your connection and try again.");
    }
    setView({ kind: "logged", points: null, already: true });
  }

  // The QR page logs on arrival: scanning the poster is the tap. Once, even if React runs effects twice.
  useEffect(() => {
    if (look !== "page" || initial !== "open" || started.current) return;
    started.current = true;
    void log();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  const done = view.kind === "logged" || (view.kind === "busy" && view.doing === "undo");
  const heading = view.kind === "refused" ? "Recovery room"
    : done ? (view.kind === "logged" && view.already && look === "page" ? recoveryWords.already : recoveryWords.logged)
    : view.kind === "busy" ? "Logging the recovery room…" : "Recovery room";
  const note = view.kind === "refused" ? refusal[view.reason]
    : view.kind === "logged" ? (view.already ? (look === "page" ? recoveryWords.alreadyNote : recoveryWords.enjoy) : pointsLine(view.points ?? 0))
    : view.kind === "busy" ? (view.doing === "undo" ? "Undoing…" : "One moment.")
    : "Used it today? Log it for your points.";

  return (
    <section className={`recovery-log${look === "page" ? " recovery-log-page" : ""}`} data-state={done ? "logged" : view.kind} aria-labelledby={`recovery-log-${look}`}>
      <div className="recovery-log-top">
        <span className="recovery-log-icon" data-done={done || undefined}>{done ? <Check size={22} aria-hidden="true" /> : <Droplet size={20} aria-hidden="true" />}</span>
        <div className="recovery-log-copy">
          <h2 id={`recovery-log-${look}`}>{heading}</h2>
          <p role="status" aria-live="polite">{note}</p>
        </div>
      </div>
      {error && <p role="alert" className="recovery-log-error">{error}</p>}
      {(view.kind === "open" || (view.kind === "busy" && view.doing === "log")) && (
        <button type="button" className="recovery-log-tap" onClick={log} disabled={view.kind === "busy"}>
          {view.kind === "busy" ? "Saving…" : recoveryWords.tap}
        </button>
      )}
      {done && (
        <button type="button" className="recovery-log-undo" onClick={undo} disabled={view.kind === "busy"}
          aria-label={view.kind === "busy" ? "Undoing" : "Undo today’s recovery room log"}>
          {view.kind === "busy" ? "Undoing…" : "Undo"}
        </button>
      )}
      {view.kind === "refused" && view.reason === "signed_out" && <Link className="recovery-log-link" href={look === "page" ? "/join?then=recovery" : "/join"} prefetch={false}>Sign in</Link>}
      {look === "page" && view.kind !== "busy" && <Link className="recovery-log-link" href="/" prefetch={false}>Go to Home</Link>}
    </section>
  );
}
