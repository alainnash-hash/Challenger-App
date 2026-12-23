import { z } from "zod";
import { localDate, summariseWeeks, weekStart } from "@/lib/domain/attendance";
import type { HomeDashboardData } from "@/lib/domain/home";
import type { ProfileData } from "@/lib/domain/profile";
import { weeklyRecap } from "@/lib/domain/recap";
import { survivorProgress, type SurvivorRows } from "@/lib/domain/survivor";
import type { LinkIssue } from "./link";

// Turns a linked member's own rows into what Home and Missions show. Pure, so
// the rules can be tested; the reads happen in ./progress.server.ts.

const snapshotSchema = z.object({
  // Snapshots saved before membership.changed existed have no flag: they were
  // current when linked.
  current: z.boolean().catch(true),
  recovery_access: z.boolean().catch(false),
  included_coaching_per_week: z.number().int().nonnegative().catch(0),
}).catch({ current: true, recovery_access: false, included_coaching_per_week: 0 });

export type MemberProgress =
  | { kind: "signed_out" }
  | { kind: "unavailable" }
  | { kind: "unlinked"; linkIssue: LinkIssue | null }
  // profile: the "You" screen, built from the same rows (no extra reads).
  | { kind: "linked"; home: HomeDashboardData; profile: ProfileData };

// The season rows the page read, without what comes from the member (their
// days and membership snapshot).
export type SeasonRows = Omit<SurvivorRows, "days" | "recoveryAccess" | "current">;

// This week's and month's bonus missions from the member's own days, worked out
// the same way the database pays them (migration 20261206010000): recovery and
// coaching per Monday-Sunday week, the check-up per calendar month. Points come
// from settings (before that migration: the agreed 100 and 50). "physio" never
// leaves this function as a word: the mission is a "checkup".
export function bonusMissions(days: { local_date: string; kinds: string[] }[], today: string, settings: {
  points_recovery?: number; bonus_coaching_points?: number; bonus_checkup_points?: number;
}): HomeDashboardData["bonusMissions"] {
  const monday = weekStart(today);
  const month = today.slice(0, 8) + "01";
  const firstWith = (kind: string, from: string) => days
    .filter((day) => day.kinds.includes(kind) && day.local_date >= from && day.local_date <= today)
    .map((day) => day.local_date).sort()[0];
  const lastCheckup = days.filter((day) => day.kinds.includes("physio") && day.local_date <= today).map((day) => day.local_date).sort().at(-1);
  const recovery = firstWith("recovery", monday);
  const recoveryDays = days.filter((day) => day.kinds.includes("recovery") && day.local_date >= monday && day.local_date <= today).length;
  const coaching = firstWith("coaching", monday);
  const checkup = firstWith("physio", month);
  return [
    { kind: "recovery", points: settings.points_recovery ?? 15, ...(recovery ? { doneOn: recovery, daysThisWeek: recoveryDays } : {}) },
    { kind: "coaching", points: settings.bonus_coaching_points ?? 100, ...(coaching ? { doneOn: coaching } : {}) },
    { kind: "checkup", points: settings.bonus_checkup_points ?? 50, ...(checkup ? { doneOn: checkup } : {}), ...(lastCheckup ? { lastOn: lastCheckup } : {}) },
  ];
}

export function homeFromRows({ member, settings, days, balance, now, season, workouts = [], holidayWeeks = [], ledger, coach = false }: {
  member: { first_name: string | null; nickname: string | null; entitlements: unknown };
  settings: { timezone: string; core_checkins_per_week: number; points_start_date?: string | null; points_checkin?: number; points_recovery?: number;
    bonus_coaching_points?: number; bonus_checkup_points?: number };
  days: { local_date: string; kinds: string[] }[];
  balance: number;
  now: number;
  season?: SeasonRows | null;
  workouts?: HomeDashboardData["workouts"];
  // The start of every holiday week the member has used, in any season: protected, they never break the streak.
  holidayWeeks?: string[];
  // The member's recent ledger rows, for the "Last week" card; without them there is no card.
  ledger?: { amount: number; source_type: string; created_at: string }[] | null;
  // Staff and the not-competing list (i_compete() said no): they can't log the recovery room and never compete, so the
  // "Try the recovery room" bonus card is left out for them (QA, 11 Dec).
  coach?: boolean;
}): HomeDashboardData {
  const today = localDate(now, settings.timezone);
  // A revoked day (no kinds left) doesn't count.
  const attended = days.filter((day) => day.kinds.length > 0).map((day) => day.local_date);
  const weeks = summariseWeeks(attended, today, settings.core_checkins_per_week, 8, holidayWeeks);
  const displayName = member.nickname?.trim() || member.first_name?.trim() || undefined;
  const entitlements = snapshotSchema.parse(member.entitlements);
  const recap = ledger && settings.points_checkin !== undefined && settings.points_recovery !== undefined ? weeklyRecap({
    today, timeZone: settings.timezone, target: settings.core_checkins_per_week, days, ledger,
    rules: { pointsStartDate: settings.points_start_date ?? null, checkin: settings.points_checkin, recovery: settings.points_recovery },
    missionDays: season?.joined ? season.completions.map((done) => done.completed_on) : null,
  }) : null;
  return {
    displayName,
    weeklyStreak: weeks.weeklyStreak,
    savers: weeks.savers,
    savedLastWeek: weeks.savedLastWeek,
    ...(settings.points_start_date ? { pointsFrom: settings.points_start_date } : {}),
    // Nash, 23 Dec: one number everywhere. In a season, the season total (the Survivor bar's own); otherwise all-time.
    ...(season && typeof season.points === "number" ? { points: season.points, pointsScope: "season" as const } : { points: balance, pointsScope: "all" as const }),
    history: weeks.history,
    core: weeks.current,
    entitlements,
    bonusMissions: bonusMissions(days, today, settings).filter((mission) => !(coach && mission.kind === "recovery")),
    workouts,
    ...(recap ? { recap } : {}),
    ...(season ? { season: survivorProgress({ ...season, days, recoveryAccess: entitlements.recovery_access, current: entitlements.current }, today) } : {}),
  };
}
