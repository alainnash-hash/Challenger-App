import { z } from "zod";
import { localDate, summariseWeeks } from "@/lib/domain/attendance";
import type { HomeDashboardData } from "@/lib/domain/home";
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
  | { kind: "linked"; home: HomeDashboardData };

export function homeFromRows({ member, settings, days, balance, now }: {
  member: { first_name: string | null; nickname: string | null; entitlements: unknown };
  settings: { timezone: string; core_checkins_per_week: number; points_start_date?: string | null };
  days: { local_date: string; kinds: string[] }[];
  balance: number;
  now: number;
}): HomeDashboardData {
  const today = localDate(now, settings.timezone);
  // A revoked day (no kinds left) doesn't count.
  const attended = days.filter((day) => day.kinds.length > 0).map((day) => day.local_date);
  const weeks = summariseWeeks(attended, today, settings.core_checkins_per_week);
  const displayName = member.nickname?.trim() || member.first_name?.trim() || undefined;
  return {
    displayName,
    weeklyStreak: weeks.weeklyStreak,
    ...(settings.points_start_date ? { pointsFrom: settings.points_start_date } : {}),
    points: balance,
    history: weeks.history,
    core: weeks.current,
    entitlements: snapshotSchema.parse(member.entitlements),
    // Bonus missions and seasons are not built yet: nothing is invented.
    bonusMissions: [],
  };
}
