"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { badgeHow, badgeName, unseenQueue, type BadgeStatus } from "@/lib/domain/badge-view";
import { badgesApi, type BadgesApi } from "@/lib/member/badges-client";
import { BadgeArt } from "./badge-art";

// "New badge" on Home (Nash, 7 Dec): the first time a badge is earned, a card with its art, its name and what it
// was for. One at a time; the rest wait their turn. "Got it" tells the server it has been seen (badge_mark_seen)
// and brings up the next. If that doesn't get through, the card just shows again next visit. The reveal is a
// short pop and glow; with reduced motion the card is simply there.
export function NewBadgeCard({ badges, api = badgesApi }: { badges: readonly BadgeStatus[]; api?: BadgesApi }) {
  const heading = useId();
  const [dismissed, setDismissed] = useState<string[]>([]);
  const queue = unseenQueue(badges).filter((badge) => !dismissed.includes(badge.id));
  const current = queue[0];
  if (!current) return null;
  const total = unseenQueue(badges).length;
  const position = total - queue.length + 1;

  function dismiss() {
    const id = current!.id;
    setDismissed((now) => [...now, id]);
    void api.markSeen(id);
  }

  return (
    // Keyed so each badge in the queue gets its own reveal.
    <section key={current.id} className="nb" aria-labelledby={heading} aria-live="polite">
      <div className="nb-art" aria-hidden="true">
        <span className="nb-glow" />
        <BadgeArt id={current.id} size={84} />
      </div>
      <div className="nb-copy">
        <p className="nb-eyebrow">New badge{total > 1 ? ` · ${position} of ${total}` : ""}</p>
        <h2 id={heading}>{badgeName(current.id)}</h2>
        <p className="nb-how">{badgeHow(current)}</p>
        <div className="nb-actions">
          <button type="button" className="survivor-button nb-dismiss" onClick={dismiss}>Got it</button>
          <Link className="nb-link" href="/account">See my badges</Link>
        </div>
      </div>
    </section>
  );
}
