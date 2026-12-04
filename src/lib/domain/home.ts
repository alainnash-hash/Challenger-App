import { z } from "zod";

const count = z.number().int().nonnegative().safe();
const missionSchema = z.object({
  kind: z.enum(["recovery", "coaching"]),
  points: count,
}).strict();

export const homeDashboardSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  weeklyStreak: count,
  // The day points started counting (Nash: "from december"); earlier visits count for streaks only.
  pointsFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  points: z.number().int().safe(),
  history: z.array(z.enum(["completed", "protected", "missed"])).default([]),
  core: z.object({
    completed: count,
    target: z.number().int().positive().safe(),
    days: z.array(z.boolean()).length(7),
  }).strict().nullable(),
  entitlements: z.object({
    current: z.boolean().default(true),
    recovery_access: z.boolean().default(false),
    included_coaching_per_week: count.default(0),
  }).default({ current: true, recovery_access: false, included_coaching_per_week: 0 }),
  // A running seasonal program; absent when there is none or the member is not in it.
  season: z.object({
    label: z.string().trim().min(1).max(30),
    name: z.string().trim().min(1).max(40),
    week: z.number().int().positive().safe(),
    weeks: z.number().int().positive().safe(),
    sessions: count,
    target: z.number().int().positive().safe(),
    reward: z.string().trim().min(1).max(24),
  }).strict().refine((season) => season.week <= season.weeks).optional(),
  bonusMissions: z.array(missionSchema).refine((missions) =>
    new Set(missions.map((mission) => mission.kind)).size === missions.length,
  ).default([]),
}).strict();

export type HomeDashboardData = z.infer<typeof homeDashboardSchema>;

export function eligibleHomeMissions(data: Pick<HomeDashboardData, "entitlements" | "bonusMissions">) {
  // A membership that has lapsed is offered nothing until it is current again.
  if (!data.entitlements.current) return [];
  return data.bonusMissions.filter((mission) => mission.kind === "recovery"
    ? data.entitlements.recovery_access
    : data.entitlements.included_coaching_per_week > 0);
}

export function missionProgressRatio(completed: number, target: number): number {
  if (!Number.isSafeInteger(completed) || completed < 0 || !Number.isSafeInteger(target) || target <= 0) {
    throw new RangeError("Expected a nonnegative check-in count and positive target.");
  }
  return Math.min(completed / target, 1);
}
