"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ImageOff } from "lucide-react";
import { actionEvent, type ActionDetail } from "./action-form";

// "Remove photo" on your own post: the photo goes, the words stay (DELETE /api/community/photo/<id>).
// Two taps, so a photo isn't lost to a stray touch.
export function RemovePhoto({ photoId }: { photoId: string }) {
  const router = useRouter();
  const [step, setStep] = useState<"idle" | "confirm" | "pending">("idle");

  async function remove() {
    setStep("pending");
    let outcome = "unavailable";
    try {
      const response = await fetch(`/api/community/photo/${photoId}`, { method: "DELETE", headers: { Accept: "application/json" } });
      if (response.status === 401) { router.push("/join"); return; }
      // Already gone (404) is as good as removed.
      if (response.ok || response.status === 404) outcome = "photo_removed";
    } catch { /* offline: say so, change nothing */ }
    setStep("idle");
    window.dispatchEvent(new CustomEvent<ActionDetail>(actionEvent, { detail: { outcome } }));
    router.refresh();
  }

  if (step === "idle") {
    return (
      <button type="button" className="community-icon community-remove-photo" onClick={() => setStep("confirm")}>
        <ImageOff size={18} aria-hidden="true" /><span>Remove photo</span>
      </button>
    );
  }
  return (
    <span className="community-remove-confirm" role="group" aria-label="Remove this photo?" aria-busy={step === "pending"}>
      <span>Remove this photo?</span>
      <button type="button" className="community-chip" onClick={() => setStep("idle")} disabled={step === "pending"} autoFocus>Keep</button>
      <button type="button" className="community-chip" data-tone="danger" onClick={() => void remove()} disabled={step === "pending"}>Yes, remove</button>
    </span>
  );
}
