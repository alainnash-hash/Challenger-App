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
    // Nash, 23 Dec (Reece: "don't you get points every time you use the recovery room?"): paid every recovery day, so
    // it never shows a weekly tick; it counts the days instead.
    case "recovery": {
      const days = mission.daysThisWeek ?? 0;
      return {
        icon: <Droplet size={20} aria-hidden="true" />, title: "Use the recovery room", done: false,
        note: days > 0 ? `${days} ${days === 1 ? "day" : "days"} this week · +${mission.points} every recovery day` : `+${mission.points} every recovery day`,
      };
    }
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
  return mission.doneOn && mission.kind !== "recovery"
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
    case "recovery": {
      const days = mission.daysThisWeek ?? 0;
      return {
        what: "Use the Recovery Room, any day you like.",
        how: "Scan the Recovery Room door with the ClubFit app and it counts automatically. Didn’t scan? Log it with “I used the recovery room today” on Home. Once a day.",
        points: `+${mission.points} every day you use it, on top of your visit points.`,
        status: days > 0 ? `${days} recovery ${days === 1 ? "day" : "days"} this week.` : "Not yet this week.",
      };
    }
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
