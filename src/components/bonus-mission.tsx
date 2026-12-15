import { Check, Droplet, HeartPulse, UserRoundCheck } from "lucide-react";
import type { HomeDashboardData } from "@/lib/domain/home";

type Mission = HomeDashboardData["bonusMissions"][number];
const weekday = new Intl.DateTimeFormat("en-AU", { weekday: "long", timeZone: "UTC" });
const shortDay = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
const at = (date: string) => new Date(`${date}T00:00:00Z`);

// The words and icon for one bonus mission, the same on Home and Missions.
// The check-up is the member's own: "check-up" on screen, never the clinic's
// name, and "just for you" so it's clear nobody else sees it (Jimmy, 4 Dec).
export function bonusMissionView(mission: Mission) {
  const done = Boolean(mission.doneOn);
  switch (mission.kind) {
    case "recovery": return {
      icon: <Droplet size={20} aria-hidden="true" />, title: "Try the recovery room", done,
      // QA, 11 Dec: not only automatic any more. A door scan counts, or the member logs it themselves.
      note: mission.doneOn ? `Done ${weekday.format(at(mission.doneOn))}` : "A door scan counts, or log it on Home or the QR",
    };
    case "coaching": return {
      icon: <UserRoundCheck size={20} aria-hidden="true" />, title: "Book a 1:1 coaching session", done,
      note: mission.doneOn ? `Done ${weekday.format(at(mission.doneOn))}` : `+${mission.points} for every PT day`,
    };
    case "checkup": return {
      icon: <HeartPulse size={20} aria-hidden="true" />, title: "Time for a check-up", done,
      note: mission.doneOn ? `Done ${shortDay.format(at(mission.doneOn))} · just for you`
        : mission.lastOn ? `Last one ${shortDay.format(at(mission.lastOn))} · just for you` : `+${mission.points} once a month · just for you`,
    };
  }
}

// Points still to earn, or a tick once it's done this week (or month).
export function BonusMissionPoints({ mission, className }: { mission: Mission; className: string }) {
  return mission.doneOn
    ? <span className={className} data-done="" aria-label="Done"><Check size={18} aria-hidden="true" /></span>
    : <span className={className}>+{mission.points}</span>;
}

// What the detail sheet says for each bonus mission: what to do, how it's
// counted, the points and where it's at. Nothing is pressed in the app: each
// one is picked up from the gym's own records.
export function bonusMissionDetails(mission: Mission) {
  const status = mission.doneOn
    ? (mission.kind === "checkup" ? `Done ${shortDay.format(at(mission.doneOn))}` : `Done ${weekday.format(at(mission.doneOn))}`)
    : mission.kind === "checkup" ? (mission.lastOn ? `Not yet this month. Last one ${shortDay.format(at(mission.lastOn))}.` : "Not yet this month.") : "Not yet this week.";
  switch (mission.kind) {
    case "recovery": return {
      what: "Use the Recovery Room this week.",
      how: "A Recovery Room door scan counts, or log it yourself: “I used the recovery room today” on Home, or the QR code in the room. Once a day.",
      points: `+${mission.points} on a recovery day, on top of your visit points.`, status,
    };
    case "coaching": return {
      what: "Book a 1:1 session with one of our coaches.",
      how: "Counted automatically once you've attended. Every PT day counts.",
      points: `+${mission.points} for every PT day. Counts on the board.`, status,
    };
    case "checkup": return {
      what: "Book your regular check-up.",
      how: "Counted automatically once you've attended. Once a month. Just for you: nobody else sees it, and it isn't on the board.",
      points: `+${mission.points}, once a month. Counts for you, not on the board.`, status,
    };
  }
}
