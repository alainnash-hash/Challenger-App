"use client";

import { useEffect, useId, useRef } from "react";

// Nash, 23 Dec (after Reece's call): "so if you missed some points please just add them", "please do that. can we do
// a popup regarding that too". The recovery room mission showed a tick after one visit a week, so some members didn't
// log the other days. Days before Wed 23 Dec are added back (+15 each) if the member tells Evan or the desk by
// Sun 27 Dec. Shown once per phone (localStorage) to members whose plan has the Recovery Room, until then.
// `after`: another one-time note's key; this one waits until that note has been read, so two never open at once.
export const RECOVERY_NOTICE_KEY = "notice:recovery-missed-days";
export const RECOVERY_NOTICE_UNTIL = "2026-12-27T13:00:00Z"; // midnight after Sun 27 Dec in Melbourne (AEDT)

function read(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return "seen"; }
}
function markSeen() {
  try { localStorage.setItem(RECOVERY_NOTICE_KEY, "seen"); } catch { /* private browsing: it may show again */ }
}

export function RecoveryMissedNotice({ now, show, after }: { now: number; show: boolean; after?: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const live = show && now < Date.parse(RECOVERY_NOTICE_UNTIL);
  useEffect(() => {
    const element = dialog.current;
    if (!live || !element || typeof element.showModal !== "function") return;
    if (read(RECOVERY_NOTICE_KEY) === "seen" || (after && read(after) !== "seen")) return;
    element.addEventListener("close", markSeen);
    element.showModal();
    return () => element.removeEventListener("close", markSeen);
  }, [live, after]);
  if (!live) return null;
  return (
    <dialog ref={dialog} className="friend-qr-dialog fix-notice" aria-labelledby={titleId}>
      <h1 id={titleId}>Missed your recovery room points?</h1>
      <div className="fix-notice-body">
        <p>The recovery room mission showed a tick after one visit, so it looked done for the week. It wasn’t: every day you use the room is +15. That one’s on us.</p>
        <p>If you used it before Wed 23 Dec and didn’t log it, tell Evan or the desk which days by Sun 27 Dec and we’ll add your +15 for each one.</p>
        <p>From now on, scan the Recovery Room door with the ClubFit app, or tap “I used the recovery room today” on Home, every day you go.</p>
        <p className="fix-notice-sign">Nash</p>
      </div>
      <div className="fix-notice-actions">
        <button type="button" className="survivor-button" autoFocus onClick={() => { markSeen(); dialog.current?.close(); }}>Got it</button>
      </div>
    </dialog>
  );
}
