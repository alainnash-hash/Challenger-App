"use client";

import { useId, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Sheet } from "../sheet";
import type { BadgeId } from "@/lib/domain/badges";
import { allBadges, badgeHow, badgeName, earnedBadges, earnedDate, nextUp, ratio, remainingText, type BadgeStatus } from "@/lib/domain/badge-view";
import { BadgeArt } from "./badge-art";

type View = { kind: "all" } | { kind: "one"; id: BadgeStatus["id"]; from: "strip" | "all" };

function Progress({ badge }: { badge: BadgeStatus & { progress: NonNullable<BadgeStatus["progress"]> } }) {
  const { progress } = badge;
  return (
    <div className="bdg-progress">
      <div className="bdg-bar" role="progressbar" aria-label={`${badgeName(badge.id)} progress`} aria-valuemin={0} aria-valuemax={progress.target}
        aria-valuenow={Math.min(progress.current, progress.target)} aria-valuetext={`${progress.current} of ${progress.target} ${progress.unit}`}>
        <div style={{ width: `${ratio(progress) * 100}%` }} />
      </div>
      <span>{remainingText(progress)}</span>
    </div>
  );
}

// The badges card on You (Nash, 7 Dec: moved out of Account): the ones earned, then the one or two closest with how far to go,
// and "See all" for the whole set with the unearned dimmed. Every badge opens a small sheet with how it is earned
// and when. Everything shown comes from the server.
export function BadgesStrip({ badges, nextUpIds = [] }: { badges: readonly BadgeStatus[]; nextUpIds?: readonly BadgeId[] }) {
  const heading = useId();
  const [view, setView] = useState<View | null>(null);
  const earned = earnedBadges(badges);
  const next = nextUp(badges, nextUpIds);
  const everything = allBadges(badges);
  const one = view?.kind === "one" ? everything.find((badge) => badge.id === view.id) : undefined;

  return (
    <section className="account-card bdg" aria-labelledby={heading}>
      <div className="bdg-head">
        <h2 id={heading}>Badges</h2>
        <span className="bdg-count" aria-label={`${earned.length} of ${everything.length} earned`}>{earned.length}<small>/{everything.length}</small></span>
      </div>

      {earned.length > 0 ? (
        <ul className="bdg-row">
          {earned.map((badge) => (
            <li key={badge.id}>
              <button type="button" className="bdg-tile" onClick={() => setView({ kind: "one", id: badge.id, from: "strip" })}>
                <BadgeArt id={badge.id} size={56} />
                <span>{badgeName(badge.id)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="account-help">No badges yet. You’ll earn them for streaks, challenges and more, and they show after your name in Community.</p>}

      {next.length > 0 && <>
        <h3 className="bdg-sub">Next up</h3>
        <ul className="bdg-next">
          {next.map((badge) => (
            <li key={badge.id}>
              <button type="button" className="bdg-next-card" onClick={() => setView({ kind: "one", id: badge.id, from: "strip" })}>
                <BadgeArt id={badge.id} size={48} locked />
                <span className="bdg-next-copy"><strong>{badgeName(badge.id)}</strong><Progress badge={badge} /></span>
                <ChevronRight size={18} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      </>}

      <button type="button" className="bdg-all" onClick={() => setView({ kind: "all" })}>See all badges</button>

      {view?.kind === "all" && (
        <Sheet title="All badges" onClose={() => setView(null)}>
          <ul className="bdg-grid">
            {everything.map((badge) => (
              <li key={badge.id}>
                <button type="button" className="bdg-tile" data-locked={!badge.earned || undefined} onClick={() => setView({ kind: "one", id: badge.id, from: "all" })}>
                  <BadgeArt id={badge.id} size={56} locked={!badge.earned} />
                  <span>{badgeName(badge.id)}</span>
                  {!badge.earned && <span className="sr-only">, not earned yet</span>}
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
      {one && view?.kind === "one" && (
        <Sheet title={badgeName(one.id)} onClose={() => setView(null)}>
          <div className="bdg-detail">
            <BadgeArt id={one.id} size={112} locked={!one.earned} />
            <dl className="sheet-facts">
              <div><dt>How it’s earned</dt><dd>{badgeHow(one)}</dd></div>
              <div><dt>{one.earned ? "Earned" : "Status"}</dt><dd>{one.earned ? (one.earnedOn ? earnedDate(one.earnedOn) : "Earned") : "Not earned yet"}</dd></div>
            </dl>
            {!one.earned && one.progress && <Progress badge={{ ...one, progress: one.progress }} />}
            {!one.earned && one.progress?.also && <p className="bdg-also">And {remainingText(one.progress.also)}.</p>}
            {view.from === "all" && (
              <button type="button" className="bdg-back" onClick={() => setView({ kind: "all" })}><ChevronLeft size={18} aria-hidden="true" />All badges</button>
            )}
          </div>
        </Sheet>
      )}
    </section>
  );
}
