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
      note: mission.doneOn ? `Done ${weekday.format(at(mission.doneOn))}` : "Detected automatically",
    };
    case "coaching": return {
      icon: <UserRoundCheck size={20} aria-hidden="true" />, title: "Book a 1:1 coaching session", done,
      note: mission.doneOn ? `Done ${weekday.format(at(mission.doneOn))}` : `+${mission.points} once you attend, once a week`,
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
