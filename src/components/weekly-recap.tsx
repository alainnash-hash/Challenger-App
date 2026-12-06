"use client";

import { useState, useSyncExternalStore } from "react";
import { Share2, X } from "lucide-react";
import { drawRecapStory, shareImage } from "./recap-story";
import type { HomeDashboardData } from "@/lib/domain/home";

type Recap = NonNullable<HomeDashboardData["recap"]>;

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const numbers = new Intl.NumberFormat("en-AU");
const shortDate = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
const date = (value: string) => shortDate.format(new Date(`${value}T00:00:00Z`));
const addDays = (value: string, days: number) => new Date(Date.parse(`${value}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const plural = (count: number, one: string, many = `${one}s`) => `${numbers.format(count)} ${count === 1 ? one : many}`;

// One true, kind line (never a guilt trip). Chosen by weeklyRecap.
function highlightText(recap: Recap) {
  const { highlight } = recap;
  switch (highlight.kind) {
    // Says what the best was (Jimmy's QA, 4 Dec).
    case "personal_best": return `Your best week yet: ${plural(recap.visits, "visit")}.`;
    case "best_since": return `Your best week since the week of ${date(highlight.since)}.`;
    case "streak": return `${highlight.weeks} weeks in a row.`;
    case "target_met": return `You hit your target of ${recap.target}.`;
    case "showed_up": return `You showed up ${recap.visits === 1 ? "once" : `${recap.visits} times`}. A good base for this week.`;
    case "fresh": return "A fresh week is ahead of you.";
  }
}

// Dismissing is a per-viewer convenience kept in localStorage, keyed by the
// week the recap is about, so next Monday's recap appears again. Storage can
// be blocked (private windows): then it is remembered for this visit only.
const storageKey = (weekStart: string) => `ahp-recap-dismissed:${weekStart}`;
const dismissedThisVisit = new Set<string>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

function isDismissed(weekStart: string) {
  if (dismissedThisVisit.has(weekStart)) return true;
  try { return localStorage.getItem(storageKey(weekStart)) !== null; } catch { return false; }
}

function dismiss(weekStart: string) {
  dismissedThisVisit.add(weekStart);
  try { localStorage.setItem(storageKey(weekStart), "1"); } catch { /* remembered for this visit only */ }
  listeners.forEach((listener) => listener());
}

// The quiet "Last week" card under the season card. No water, no accent bar:
// the season card stays the hero.
export function WeeklyRecap({ recap }: { recap: Recap }) {
  // Shown until the browser says otherwise, so the server render and first paint include it.
  const hidden = useSyncExternalStore(subscribe, () => isDismissed(recap.weekStart), () => false);
  if (hidden) return null;

  const stats = [
    { label: "Visits", value: String(recap.visits), note: recap.visits >= recap.target ? `Target of ${recap.target} met` : `Target ${recap.target}` },
    { label: "Points", value: `${recap.points > 0 ? "+" : ""}${numbers.format(recap.points)}`, note: "Earned" },
    ...(recap.missionsDone === undefined ? [] : [{ label: "Survivor missions", value: String(recap.missionsDone), note: "Done" }]),
    ...(recap.streak > 0 ? [{ label: "Streak", value: String(recap.streak), note: recap.streak === 1 ? "Week in a row" : "Weeks in a row" }] : []),
  ];

  return (
    <section className="recap-card" aria-labelledby="recap-heading">
      <div className="recap-top">
        <div>
          <p className="home-muted">{date(recap.weekStart)} to {date(addDays(recap.weekStart, 6))}</p>
          <h2 id="recap-heading">Last week</h2>
        </div>
        <button type="button" className="recap-dismiss" aria-label="Dismiss last week’s recap" onClick={() => dismiss(recap.weekStart)}>
          <X size={18} aria-hidden="true" />
        </button>
      </div>
      <p className="recap-line">{highlightText(recap)}</p>
      <ul className="home-days recap-days" aria-label={`Visits last week, ${plural(recap.visits, "day")}`}>
        {weekdays.map((day, index) => <li key={day} data-attended={recap.days[index]}
          aria-label={`${day}: ${recap.days[index] ? "visit recorded" : "no visit recorded"}`}>
          <span aria-hidden="true">{day.slice(0, 1)}</span>
        </li>)}
      </ul>
      <dl className="recap-stats">
        {stats.map((stat) => <div key={stat.label}>
          <dt>{stat.label}</dt>
          <dd>{stat.value}</dd>
          <dd className="home-muted">{stat.note}</dd>
        </div>)}
      </dl>
      <RecapShare recap={recap} />
    </section>
  );
}

// The image's headline: short, because the numbers sit right under it.
export function storyHeadline(recap: Recap) {
  const { highlight } = recap;
  switch (highlight.kind) {
    case "personal_best": return "Your best week yet.";
    case "best_since": return `Best week since ${date(highlight.since)}.`;
    case "streak": return `${highlight.weeks} weeks in a row.`;
    case "target_met": return "Target hit.";
    case "showed_up": return "Showed up. Building.";
    case "fresh": return "A fresh week ahead.";
  }
}

// Share last week as a story image, tagged @assethp (Nash, 4 Dec).
function RecapShare({ recap }: { recap: Recap }) {
  const [state, setState] = useState<"idle" | "busy" | "saved" | "failed">("idle");
  async function share() {
    setState("busy");
    try {
      const blob = await drawRecapStory({ ...recap, headline: storyHeadline(recap) });
      const result = await shareImage(blob, `ahp-last-week-${recap.weekStart}.png`);
      setState(result === "saved" ? "saved" : "idle");
    } catch {
      setState("failed");
    }
  }
  return (
    <div className="recap-share">
      <button type="button" className="survivor-button" data-tone="quiet" onClick={share} disabled={state === "busy"}>
        <Share2 size={18} aria-hidden="true" />Share to your story
      </button>
      {state === "saved" && <p className="home-muted" role="status">Image saved. Post it to your story, tag @assethp and add #summersurvivor.</p>}
      {state === "failed" && <p className="home-muted" role="alert">Your phone couldn’t make the image. Please try again.</p>}
    </div>
  );
}
