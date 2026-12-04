import { z } from "zod";
import { localDate, summariseWeeks } from "@/lib/domain/attendance";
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

export function homeFromRows({ member, settings, days, balance, now, season, workouts = [], holidayWeeks = [], ledger }: {
  member: { first_name: string | null; nickname: string | null; entitlements: unknown };
  settings: { timezone: string; core_checkins_per_week: number; points_start_date?: string | null; points_checkin?: number; points_recovery?: number };
  days: { local_date: string; kinds: string[] }[];
  balance: number;
  now: number;
  season?: SeasonRows | null;
  workouts?: HomeDashboardData["workouts"];
  // The start of every holiday week the member has used, in any season: protected, they never break the streak.
  holidayWeeks?: string[];
  // The member's recent ledger rows, for the "Last week" card; without them there is no card.
  ledger?: { amount: number; source_type: string; created_at: string }[] | null;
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
    points: balance,
    history: weeks.history,
    core: weeks.current,
    entitlements,
    // Bonus missions are not built yet: nothing is invented.
    bonusMissions: [],
    workouts,
    ...(recap ? { recap } : {}),
    ...(season ? { season: survivorProgress({ ...season, days, recoveryAccess: entitlements.recovery_access, current: entitlements.current }, today) } : {}),
  };
}
