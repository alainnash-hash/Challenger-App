"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Check, Lock } from "lucide-react";
import type { HomeDashboardData } from "@/lib/domain/home";
import { benchmarkSideQuest, challengeDeadline, challengeRules } from "@/lib/domain/challenge-rules";
import { formatTime } from "@/lib/domain/season-goal";
import { Sheet } from "./sheet";

type Challenge = NonNullable<HomeDashboardData["season"]>["challenges"][number];
const numbers = new Intl.NumberFormat("en-AU");
const day = new Intl.DateTimeFormat("en-AU", { day: "numeric", timeZone: "UTC" });
const dayMonth = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
const weekdayShort = new Intl.DateTimeFormat("en-AU", { weekday: "short", timeZone: "UTC" });
const weekdayLong = new Intl.DateTimeFormat("en-AU", { weekday: "long", timeZone: "UTC" });
const dayMonthLong = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", timeZone: "UTC" });
const date = (value: string) => new Date(`${value}T00:00:00Z`);
// "Mon 14 Dec" / "Monday 14 December".
const opensOn = (value: string) => `${weekdayShort.format(date(value))} ${dayMonth.format(date(value))}`;
const opensOnLong = (value: string) => `${weekdayLong.format(date(value))} ${dayMonthLong.format(date(value))}`;

// "14–20 Dec", or "28 Dec – 3 Jan" across a month.
export function weekDates(from: string, to: string): string {
  return from.slice(0, 7) === to.slice(0, 7) ? `${day.format(date(from))}–${dayMonth.format(date(to))}` : `${dayMonth.format(date(from))} – ${dayMonth.format(date(to))}`;
}

// The full rules (Evan's wording, ../lib/domain/challenge-rules): hype, what to do,
// the Countdown's 12 exercises, proof, points and the deadline from the week.
export function ChallengeRulesBody({ title, body, points, to, rules = challengeRules[title] }: {
  title: string; body: string; points: number; to: string; rules?: { hype?: string; todo: readonly string[]; exercises?: readonly string[]; proof: string; pointsNote?: string };
}) {
  return <>
    {rules?.hype && <p className="challenge-hype">“{rules.hype}”</p>}
    <dl className="sheet-facts">
      <div><dt>What to do</dt><dd>{rules ? <ul className="challenge-todo">{rules.todo.map((line) => <li key={line}>{line}</li>)}</ul> : body}</dd></div>
      {rules?.exercises && <div><dt>The {rules.exercises.length} exercises, 25 reps each</dt><dd><ol className="challenge-exercises">{rules.exercises.map((line) => <li key={line}>{line}</li>)}</ol></dd></div>}
      {rules && <div><dt>Proof</dt><dd>{rules.proof}</dd></div>}
      <div><dt>Points</dt><dd>+{numbers.format(points)}, once.{rules?.pointsNote ? ` ${rules.pointsNote}` : ""}</dd></div>
      <div><dt>Deadline</dt><dd>{challengeDeadline(to)}</dd></div>
    </dl>
  </>;
}

// "Full rules" on this week's big card: the same sheet, opened from the card.
export function ChallengeRulesButton({ challenge }: { challenge: Challenge }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="challenge-rules-link" aria-haspopup="dialog" onClick={() => setOpen(true)}>Full rules</button>
    {open && <Sheet title={challenge.title} onClose={() => setOpen(false)}>
      <ChallengeRulesBody title={challenge.title} body={challenge.body} points={challenge.points} to={challenge.to} />
    </Sheet>}
  </>;
}

const statusText = (challenge: Challenge) => challenge.status === "this_week" ? "This week"
  : challenge.status === "done" ? "Done" : challenge.status === "upcoming" ? `Opens ${opensOn(challenge.from)}` : "Missed";

// Every week's challenge and the side quest (Nash, 7 Dec: "list them down there
// maybe? likc clickable"). Each row opens its rules; only this week's can be done,
// with the same action as the card above (passed in as `action`).
// The side quest runs in week 6 (`week` is the season's current week): before then it says when it opens, in week 6
// it goes to the retest in Benchmarks on the profile (only when Benchmarks is on: `retest`), then it has closed.
export function SeasonChallenges({ challenges, action, sideQuestFrom, sideQuestTo, week, retest = false }: {
  challenges: Challenge[]; action: ReactNode; sideQuestFrom: string | null; sideQuestTo: string | null; week: number; retest?: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const shown = challenges.find((challenge) => challenge.id === open);
  // Like a game (Nash, 8 Dec): next week's challenge shows, the weeks after it stay a secret until they come round:
  // a plain row with the date it opens, nothing to tap ("if they click the secret challenge dont do anything").
  const secret = (challenge: Challenge) => challenge.status === "upcoming" && challenge.week > week + 1;
  const rowCopy = (challenge: Challenge, title: string) => <>
    <span className="challenge-row-copy">
      <span className="challenge-row-meta">Wk {challenge.week} · {weekDates(challenge.from, challenge.to)}</span>
      <span className="challenge-row-title">{title}</span>
      <span className="challenge-row-status">
        {challenge.status === "done" && <Check size={14} aria-hidden="true" />}
        {challenge.status === "upcoming" && <Lock size={13} aria-hidden="true" />}
        {statusText(challenge)}
      </span>
    </span>
    <span className="challenge-row-points">+{numbers.format(challenge.points)}</span>
  </>;
  const quest = week < 6 ? "upcoming" : week === 6 ? "this_week" : "missed";
  const questText = quest === "this_week" ? "This week" : quest === "missed" ? "Closed" : sideQuestFrom ? `Opens ${opensOn(sideQuestFrom)}` : "Opens in week 6";
  return (
    <section className="challenge-list-wrap" aria-labelledby="season-challenges-heading">
      <h3 id="season-challenges-heading" className="challenge-list-heading">Season challenges</h3>
      <ul className="challenge-list">
        {challenges.map((challenge) => (
          <li key={challenge.id}>
            {secret(challenge) ? <div className="challenge-row" data-status={challenge.status} data-secret="">{rowCopy(challenge, "Secret challenge")}</div>
              : <button type="button" className="challenge-row" data-status={challenge.status} aria-haspopup="dialog" onClick={() => setOpen(challenge.id)}
                aria-label={`Week ${challenge.week}, ${weekDates(challenge.from, challenge.to)}: ${challenge.title}, ${numbers.format(challenge.points)} points, ${statusText(challenge)}. Open the rules`}>
                {rowCopy(challenge, challenge.title)}
              </button>}
          </li>
        ))}
        <li>
          <button type="button" className="challenge-row" data-status={quest} aria-haspopup="dialog" onClick={() => setOpen("side-quest")}
            aria-label={`Side quest: ${benchmarkSideQuest.title}, ${benchmarkSideQuest.points} points, ${questText}. Open the rules`}>
            <span className="challenge-row-copy">
              <span className="challenge-row-meta">Side quest{sideQuestFrom && sideQuestTo ? ` · Wk 6 · ${weekDates(sideQuestFrom, sideQuestTo)}` : ""}</span>
              <span className="challenge-row-title">{benchmarkSideQuest.title}</span>
              <span className="challenge-row-status">
                {quest === "upcoming" && <Lock size={13} aria-hidden="true" />}
                {questText}
              </span>
            </span>
            <span className="challenge-row-points">+{benchmarkSideQuest.points}</span>
          </button>
        </li>
      </ul>

      {shown && <Sheet title={shown.title} onClose={() => setOpen(null)}>
        <p className="challenge-sheet-week">Week {shown.week} · {weekDates(shown.from, shown.to)}</p>
        <ChallengeRulesBody title={shown.title} body={shown.body} points={shown.points} to={shown.to} />
        {shown.status === "this_week" ? action
          : shown.status === "done" ? <p className="survivor-done"><Check size={18} aria-hidden="true" />{shown.resultSeconds !== undefined ? `Done. Your time: ${formatTime(shown.resultSeconds)}` : "Done"}</p>
          : shown.status === "upcoming" ? <button type="button" className="survivor-button" disabled>Opens {opensOnLong(shown.from)}</button>
          : <p className="missions-muted">This week has closed.</p>}
      </Sheet>}
      {open === "side-quest" && <Sheet title={benchmarkSideQuest.title} onClose={() => setOpen(null)}>
        <p className="challenge-sheet-week">Side quest · week 6</p>
        {sideQuestTo ? <ChallengeRulesBody title={benchmarkSideQuest.title} body="" points={benchmarkSideQuest.points} to={sideQuestTo} rules={benchmarkSideQuest} />
          : <p className="missions-muted">{benchmarkSideQuest.todo.join(" ")}</p>}
        {quest === "upcoming" ? <button type="button" className="survivor-button" disabled>{sideQuestFrom ? `Opens ${opensOnLong(sideQuestFrom)}` : "Opens in week 6"}</button>
          : quest === "missed" ? <p className="missions-muted">This side quest has closed.</p>
          : retest && <Link className="survivor-button" href="/account#bm-heading" prefetch={false}>Enter your retest time</Link>}
      </Sheet>}
    </section>
  );
}
