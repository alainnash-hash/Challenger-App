"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";

// Share the member's invite link: the phone's share sheet where there is one, otherwise copy it.
// A cancelled share sheet says nothing; a failed copy points at the link printed under the buttons.
export function ShareInviteLink({ url }: { url: string }) {
  const [message, setMessage] = useState("");
  async function share() {
    setMessage("");
    if (typeof navigator.share === "function") {
      try {
        // The link only: with text as well, a share sheet's Copy joins them into one piece of text, which a browser opens as
        // a search (Nash, 23 Dec). Messages and WhatsApp still show the invite page's preview.
        await navigator.share({ url });
      } catch { /* cancelled */ }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Link copied");
    } catch {
      setMessage("Copy the link below to share it.");
    }
  }
  return <>
    <button type="button" className="survivor-button" onClick={share}>Share my link</button>
    <p className="friend-share-note" role="status">{message}</p>
  </>;
}

// The member's QR, full screen, for a friend standing next to them to scan (Nash, 18 Dec: "Share first, QR on tap").
// A native modal <dialog>: the browser handles focus, Esc and the back gesture. closedby="any" lets a tap outside
// close it; Safari doesn't support closedby yet, so the same tap-outside is added there by hand.
export function ShowInviteQr({ qrSvg, link }: { qrSvg: string; link: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    if (!element || typeof HTMLDialogElement === "undefined" || "closedBy" in HTMLDialogElement.prototype) return;
    // Test the pointer position, not the target: the dialog is also the target for its own padding.
    const outside = (event: PointerEvent) => {
      const box = element.getBoundingClientRect();
      return event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom;
    };
    let pressedOutside = false;
    const down = (event: PointerEvent) => { pressedOutside = outside(event); };
    const up = (event: PointerEvent) => { if (pressedOutside && outside(event)) element.close(); };
    element.addEventListener("pointerdown", down);
    element.addEventListener("pointerup", up);
    return () => { element.removeEventListener("pointerdown", down); element.removeEventListener("pointerup", up); };
  }, []);
  return <>
    <button type="button" className="survivor-button" data-tone="quiet" onClick={() => dialog.current?.showModal()}>Show my QR</button>
    <dialog ref={dialog} className="friend-qr-dialog" aria-labelledby={titleId} {...({ closedby: "any" } as Record<string, string>)}>
      <h1 id={titleId}>Scan to train at Asset</h1>
      {/* The SVG is drawn on our own server from the member's own link (lib/referrals/qr.ts): paths only, no script. */}
      <div className="friend-qr" role="img" aria-label="QR code for your invite link" dangerouslySetInnerHTML={{ __html: qrSvg }} />
      <p className="friend-link">{link}</p>
      <form method="dialog">
        <button type="submit" className="survivor-button" autoFocus>Done</button>
      </form>
    </dialog>
  </>;
}
