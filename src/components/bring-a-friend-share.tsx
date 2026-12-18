"use client";

import { useState } from "react";

// Share the member's invite link: the phone's share sheet where there is one, otherwise copy it.
// A cancelled share sheet says nothing; a failed copy points at the link printed above the button.
export function ShareInviteLink({ url }: { url: string }) {
  const [message, setMessage] = useState("");
  async function share() {
    setMessage("");
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Train with me at Asset", text: "Join me at Asset Health & Performance.", url });
      } catch { /* cancelled */ }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Link copied");
    } catch {
      setMessage("Copy the link above to share it.");
    }
  }
  return <>
    <button type="button" className="survivor-button" onClick={share}>Share link</button>
    <p className="friend-share-note" role="status">{message}</p>
  </>;
}
