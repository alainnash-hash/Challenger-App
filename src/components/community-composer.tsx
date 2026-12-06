"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { Camera, X } from "lucide-react";
import { CONSENT_LABEL, CONSENT_REQUIRED, UNAVAILABLE, photoErrorMessage, prepareErrorMessage } from "@/lib/domain/photo-post";
import { PhotoPrepareError, downscalePhoto } from "@/lib/photos/downscale";
import { actionEvent, type ActionDetail } from "./action-form";

// The Community composer: words, and now an optional photo. Without a photo it posts to /api/community/post
// exactly as before. With one, the photo is shrunk in the browser (src/lib/photos/downscale.ts), shown back to the
// member with the privacy notice and the REQUIRED consent tick, then sent to /api/community/photo.
// The picker is switched off until the page's scripts are ready, so a photo is never lost to a plain form post.
const noop = () => () => {};
const tell = (outcome: string) => window.dispatchEvent(new CustomEvent<ActionDetail>(actionEvent, { detail: { outcome } }));

type Chosen = { blob: Blob; url: string };

export function CommunityComposer({ mission }: { mission?: { id: string; title: string } }) {
  const router = useRouter();
  const ready = useSyncExternalStore(noop, () => true, () => false);
  const picker = useRef<HTMLInputElement>(null);
  const tick = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [alt, setAlt] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<{ text: string; field?: "photo" | "consent" } | null>(null);
  const [step, setStep] = useState<"idle" | "preparing" | "posting">("idle");
  const url = chosen?.url;

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const clearPhoto = () => { setChosen(null); setAlt(""); setConsent(false); setError(null); };

  async function choose(file: File | undefined) {
    if (!file) return;
    setError(null);
    setStep("preparing");
    try {
      const blob = await downscalePhoto(file);
      setChosen({ blob, url: URL.createObjectURL(blob) });
      setConsent(false);
    } catch (failure) {
      setError({ text: prepareErrorMessage(failure instanceof PhotoPrepareError ? failure.code : "unreadable"), field: "photo" });
    }
    setStep("idle");
    if (picker.current) picker.current.value = "";
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step !== "idle") return;
    const form = event.currentTarget;
    const data = new FormData(form);

    if (!chosen) {
      // Words only: the same background post as every other Community action.
      setStep("posting");
      let outcome = "unavailable";
      try {
        const response = await fetch("/api/community/post", { method: "POST", body: data, headers: { Accept: "application/json" } });
        if (response.status === 401) { router.push("/join"); return; }
        const reply = (await response.json().catch(() => null)) as { outcome?: unknown } | null;
        if (typeof reply?.outcome === "string") outcome = reply.outcome;
      } catch { /* offline: say so, change nothing */ }
      setStep("idle");
      if (!["invalid", "unavailable", "limited"].includes(outcome)) form.reset();
      tell(outcome);
      router.refresh();
      return;
    }

    if (!consent) {
      setError({ text: CONSENT_REQUIRED, field: "consent" });
      tick.current?.focus();
      return;
    }
    setError(null);
    setStep("posting");
    const body = new FormData();
    body.set("photo", new File([chosen.blob], "photo.jpg", { type: "image/jpeg" }));
    body.set("body", String(data.get("body") ?? ""));
    body.set("consent", "1");
    if (alt.trim()) body.set("alt", alt.trim());
    if (mission) body.set("mission", mission.id);
    try {
      const response = await fetch("/api/community/photo", { method: "POST", body, headers: { Accept: "application/json" } });
      if (response.status === 401) { router.push("/join"); return; }
      const reply = (await response.json().catch(() => null)) as { result?: unknown; error?: unknown; field?: unknown; reason?: unknown; photo?: { state?: unknown } } | null;
      if (response.ok && reply?.result === "posted") {
        form.reset();
        clearPhoto();
        setStep("idle");
        tell(reply.photo?.state === "held" ? "photo_held" : "posted");
        router.refresh();
        return;
      }
      setError({ text: photoErrorMessage(response.status, reply), field: reply?.error === "consent_required" ? "consent" : undefined });
    } catch {
      setError({ text: UNAVAILABLE });
    }
    setStep("idle");
  }

  return (
    <form className="community-form" method="post" action="/api/community/post" onSubmit={submit} aria-busy={step !== "idle"} data-pending={step === "posting" || undefined}>
      {mission && <><span className="community-mission-tag">Week mission · {mission.title}</span>
        <input type="hidden" name="mission" value={mission.id} /></>}
      <label htmlFor="community-body">{mission ? "Your post for this week’s mission" : chosen ? "Say something about your photo" : "Share something with the gym"}</label>
      <textarea id="community-body" name="body" required maxLength={500} autoFocus={Boolean(mission)}
        placeholder={mission ? "Tell the gym…" : chosen ? "Add a few words…" : "Share something with the gym…"} />

      {chosen && (
        <div className="community-photo-compose">
          <div className="community-photo-preview">
            {/* A blob made in this browser: next/image can't optimise it. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={chosen.url} alt={alt.trim() || "Preview of your photo"} />
            <button type="button" className="community-photo-clear" onClick={clearPhoto} aria-label="Take this photo out of your post"><X size={18} aria-hidden="true" /></button>
          </div>
          <label htmlFor="community-photo-alt">Describe the photo (optional)</label>
          <input id="community-photo-alt" className="community-photo-alt" value={alt} onChange={(event) => setAlt(event.target.value)}
            maxLength={160} placeholder="Helps people who use a screen reader" autoComplete="off" />
          <div className="community-photo-notice">
            <strong>Before you post</strong>
            <p>Photos are seen by every member of the AHP community. Only share a photo you are happy for them all to see.</p>
            <p>If other people are in it, make sure they are happy for you to share it. If you’re not sure, leave them out.</p>
            <p>We remove the location and camera details from your photo. Staff can remove any photo.</p>
          </div>
          <label className="community-consent" data-invalid={error?.field === "consent" || undefined}>
            <input ref={tick} type="checkbox" checked={consent} onChange={(event) => { setConsent(event.target.checked); if (event.target.checked && error?.field === "consent") setError(null); }}
              aria-invalid={error?.field === "consent" || undefined} aria-describedby={error ? "community-photo-error" : undefined} />
            <span>{CONSENT_LABEL}</span>
          </label>
        </div>
      )}

      {error && <p id="community-photo-error" className="community-error" role="alert">{error.text}</p>}
      {step === "preparing" && <p className="community-muted" role="status">Getting your photo ready…</p>}
      {step === "posting" && chosen && <p className="community-muted" role="status">Posting your photo…</p>}

      <div className="community-form-actions">
        {chosen ? <span className="community-muted">Up to 500 characters.</span> : (
          <>
            <button type="button" className="community-composer-photo" disabled={!ready || step !== "idle"} onClick={() => picker.current?.click()} aria-label="Add a photo">
              <Camera size={20} aria-hidden="true" />
            </button>
            <span className="community-muted">Everyone in the gym can see this. Up to 500 characters.</span>
          </>
        )}
        <button type="submit" className="survivor-button" disabled={step !== "idle"}>{chosen ? "Post photo" : "Post"}</button>
      </div>
      {/* No name: the file is sent as `photo` by the script above, never by a plain form post. */}
      <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp" hidden tabIndex={-1} aria-hidden="true" disabled={!ready}
        onChange={(event) => void choose(event.target.files?.[0])} data-testid="community-photo-input" />
    </form>
  );
}
