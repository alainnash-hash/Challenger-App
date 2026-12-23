import { z } from "zod";

const count = z.number().int().nonnegative().safe();
// Bonus missions (Nash, 4 Dec): the recovery room (paid per visit), 1:1
// coaching (+100 every PT day, Nash 15 Dec) and a check-up (+50 once a month). "checkup" is
// the member's own, private: the word on screen is "check-up", and lastOn (their
// last one) is shown only to them.
const missionSchema = z.object({
  kind: z.enum(["recovery", "coaching", "checkup"]),
  points: count,
  // Done this period (week for recovery and coaching, month for the check-up), and when.
  doneOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  lastOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  // Recovery only: the recovery days so far this week (paid every day, Nash 23 Dec).
  daysThisWeek: count.optional(),
}).strict();

export const homeDashboardSchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  weeklyStreak: count,
  // Streak savers banked now (at most 2; worked out from history in summariseWeeks) and whether one covered last week.
  savers: count.max(2).default(0),
  savedLastWeek: z.boolean().default(false),
  // The day points started counting (Nash: "from december"); earlier visits count for streaks only.
  pointsFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  points: z.number().int().safe(),
  // What points counts: the running season's total ("season") or every point ever ("all", outside a season).
  pointsScope: z.enum(["season", "all"]).default("all"),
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
    // 0 during a pre-season.
    week: z.number().int().nonnegative().safe(),
    weeks: z.number().int().positive().safe(),
    sessions: count,
    target: z.number().int().positive().safe(),
    // Evan's season: the member's own season points (null: unread) and the points a finisher needs (0: none).
    points: z.number().int().safe().nullable().optional(),
    targetPoints: count.optional(),
    // Null until Nash decides it: "Survivor reward: coming soon".
    reward: z.string().trim().min(1).max(24).nullable(),
    // Summer Survivor (survivorProgress in ./survivor). Defaults keep the sample
    // page and a season without these details working.
    joined: z.boolean().default(true),
    running: z.boolean().default(true),
    startsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    weekOneOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    // The season's last day, and the member's singlet size (given once they reach the target).
    endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    // Any value the database holds (a new size added there must not break Home); shown as words by singletSizeLabel.
    singletSize: z.string().min(1).max(20).nullable().optional(),
    // Singlet pre-order: the last day a size can be changed (the order cut-off), and whether it has passed.
    singletOrderBy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    singletLocked: z.boolean().optional(),
    // The member's own three Game Plan goals (week-6 challenge), private to them and their coach.
    gamePlan: z.array(z.string().min(1).max(140)).length(3).optional(),
    lapsed: z.boolean().default(false),
    // Staff and the not-competing list (Nash, 8 Dec: "use app, never compete"): their own progress, no singlet or prizes.
    coach: z.boolean().optional(),
    mission: z.object({
      id: z.string().min(1).max(64),
      title: z.string().trim().min(1).max(80),
      body: z.string().trim().min(1).max(240),
      place: z.enum(["app", "gym", "challenge"]),
      points: count,
      done: z.boolean(),
      // A challenge's proof, and the time the member entered (week 1's row), in seconds.
      proof: z.enum(["time", "scan", "honour", "staff", "goals"]).optional(),
      resultSeconds: z.number().int().min(30).max(7200).optional(),
    }).strict().nullable().default(null),
    // Every week's challenge (survivorProgress); the body is the short database line, the full rules are content.
    challenges: z.array(z.object({
      id: z.string().min(1).max(64),
      week: z.number().int().positive().max(52),
      title: z.string().trim().min(1).max(80),
      body: z.string().trim().min(1).max(500),
      points: count,
      proof: z.enum(["time", "scan", "honour", "staff", "goals"]).optional(),
      from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      status: z.enum(["this_week", "done", "upcoming", "missed"]),
      resultSeconds: z.number().int().min(30).max(7200).optional(),
    }).strict()).max(52).default([]),
    share: z.object({ points: count, claimed: z.boolean() }).strict().optional(),
    holiday: z.object({
      on: z.boolean(), weeksUsed: count, weeksMax: count, awayThisWeek: count, awayMax: count, loggedToday: z.boolean(),
      from: z.string().max(10).optional(), to: z.string().max(10).optional(),
      // A timed away workout in progress: the server's start time.
      running: z.object({ workout: z.enum(["run", "walk", "swim", "ride", "home", "other"]), startedAt: z.string().max(40) }).strict().optional(),
    }).strict().optional(),
  }).strict().refine((season) => season.week <= season.weeks).optional(),
  // How last week went (weeklyRecap in ./recap); absent until the member has a past visit.
  recap: z.object({
    weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    days: z.array(z.boolean()).length(7),
    visits: count,
    target: z.number().int().positive().safe(),
    streak: count,
    points: count,
    missionsDone: count.optional(),
    highlight: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("personal_best") }).strict(),
      z.object({ kind: z.literal("best_since"), since: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict(),
      z.object({ kind: z.literal("streak"), weeks: count }).strict(),
      z.object({ kind: z.literal("target_met") }).strict(),
      z.object({ kind: z.literal("showed_up") }).strict(),
      z.object({ kind: z.literal("fresh") }).strict(),
    ]),
  }).strict().optional(),
  // Coach workouts assigned to this member (the note is theirs alone).
  workouts: z.array(z.object({
    id: z.string().min(1).max(64),
    title: z.string().trim().min(1).max(80),
    coach: z.string().trim().min(1).max(80),
    note: z.string().max(500).nullable(),
    dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    points: count,
    done: z.boolean(),
    exercises: z.array(z.object({ name: z.string().trim().min(1).max(80), detail: z.string().max(120).nullable() }).strict()).max(20),
  }).strict()).max(50).default([]),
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
    : mission.kind === "coaching" ? data.entitlements.included_coaching_per_week > 0 : true);
}

export function missionProgressRatio(completed: number, target: number): number {
  if (!Number.isSafeInteger(completed) || completed < 0 || !Number.isSafeInteger(target) || target <= 0) {
    throw new RangeError("Expected a nonnegative check-in count and positive target.");
  }
  return Math.min(completed / target, 1);
}
