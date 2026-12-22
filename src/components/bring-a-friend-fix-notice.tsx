"use client";

import Link from "next/link";
import { useEffect, useId, useRef } from "react";

// Nash, 23 Dec: "make a pop up about the fix tell honestly the refereal link was broken now its fixed you can resend
// the link ... make this better in my voice". From 18 to 23 Dec, Share my link handed the share sheet a sentence and
// the link, and the sheet's Copy joined them into one search. Shown once per phone (localStorage), while Bring a
// friend is on, until Sun 3 Jan. A native modal <dialog>, as in bring-a-friend-share.tsx.
export const FIX_NOTICE_KEY = "notice:bring-a-friend-link-fixed";
export const FIX_NOTICE_UNTIL = "2027-01-03T13:00:00Z";

function seen(): boolean {
  try { return localStorage.getItem(FIX_NOTICE_KEY) === "seen"; } catch { return true; }
}
function markSeen() {
  try { localStorage.setItem(FIX_NOTICE_KEY, "seen"); } catch { /* private browsing: it may show again */ }
}

export function BringAFriendFixNotice({ now, points }: { now: number; points: number | null }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const live = points !== null && now < Date.parse(FIX_NOTICE_UNTIL);
  useEffect(() => {
    const element = dialog.current;
    if (!live || !element || seen() || typeof element.showModal !== "function") return;
    element.addEventListener("close", markSeen);
    element.showModal();
    return () => element.removeEventListener("close", markSeen);
  }, [live]);
  if (!live) return null;
  return (
    <dialog ref={dialog} className="friend-qr-dialog fix-notice" aria-labelledby={titleId}>
      <h1 id={titleId}>Sorry, your invite link was broken</h1>
      <div className="fix-notice-body">
        <p>If you shared your Bring a friend link before Wed 23 Dec, it may have opened a Google search instead of your invite. That one’s on us.</p>
        <p>It’s fixed now. If you sent it to anyone, please send it again. Your QR code worked the whole time.</p>
        <p>Every friend who’s new to Asset and starts a paid trial or membership still gets you +{points}.</p>
        <p className="fix-notice-sign">Nash</p>
      </div>
      <div className="fix-notice-actions">
        <Link href="/rewards#bring-a-friend" prefetch={false} className="survivor-button" onClick={() => { markSeen(); dialog.current?.close(); }}>
          Send my link again
        </Link>
        <button type="button" className="survivor-button" data-tone="quiet" autoFocus onClick={() => { markSeen(); dialog.current?.close(); }}>Got it</button>
      </div>
    </dialog>
  );
}
