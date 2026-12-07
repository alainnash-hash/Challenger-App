import { z } from "zod";

// The badges a member can show after their name (artwork by Nash, 2026-12-03,
// in public/badges/). How each is earned is decided on the server; the app only
// shows the one it is given. "locked" art is for a not-yet-earned state and is
// never shown after a name.
export const badges = {
  "streak-4": "4-week streak",
  "streak-8": "8-week streak",
  "streak-12": "12-week streak",
  "streak-26": "26-week streak",
  "streak-52": "52-week streak",
  "early-bird": "Early bird",
  "monthly-challenge": "Monthly challenge finished",
  "core-mission": "Core mission regular",
  contributor: "Community contributor",
  "first-post": "First post",
  "summer-survivor": "Summer Survivor",
} as const;

export type BadgeId = keyof typeof badges;

export const badgeSchema = z.enum(Object.keys(badges) as [BadgeId, ...BadgeId[]]);

export function badgeImage(id: BadgeId) {
  return `/badges/${id}.webp`;
}

// ---- Earning (migration 20261208060000) ----
// What my_badges() answers, and what the app gets after the streak progress is added. The words (what each
// badge is for) stay in the app; the server sends only data. Nothing about a member's visits other than
// these counts is ever sent, and nothing from physio or any clinic data feeds any badge.
export const badgeUnits = ["weeks", "posts", "sessions", "visits", "points"] as const;
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const progressPart = z.object({
  current: z.number().int().min(0),
  target: z.number().int().min(1),
  remaining: z.number().int().min(0),
  unit: z.enum(badgeUnits),
}).strict();
// `also` is the second half of a two-part badge: Summer Survivor (sessions AND points), the Monthly challenge (your
// own visits AND the gym's total).
export const badgeProgressSchema = progressPart.extend({ also: progressPart.optional() }).strict();
export const badgeItemSchema = z.object({
  id: badgeSchema,
  earned: z.boolean(),
  earnedOn: isoDate.nullable(),
  // An earned badge the member has not looked at yet is not seen; one not earned counts as seen.
  seen: z.boolean(),
  progress: badgeProgressSchema.nullable(),
}).strict();
export type BadgeItem = z.infer<typeof badgeItemSchema>;
export type BadgeProgress = z.infer<typeof badgeProgressSchema>;

// The database's answer (the streak badges' progress is null: only the app side knows the member's weekly streak).
export const myBadgesRpcSchema = z.object({
  best: badgeSchema.nullable(),
  newest: badgeSchema.nullable(),
  badges: z.array(badgeItemSchema).length(Object.keys(badges).length),
}).strict();

// What the member sends when they have looked at a badge they earned.
export const seenBadgeSchema = z.object({ badge: badgeSchema }).strict();

export type MyBadges = { best: BadgeId | null; newest: BadgeId | null; nextUp: BadgeId[]; badges: BadgeItem[] };

// The weekly streak badges and the weeks each needs.
export const streakBadgeWeeks = { "streak-4": 4, "streak-8": 8, "streak-12": 12, "streak-26": 26, "streak-52": 52 } as const;

// The member's badges as the app shows them: the streak badges still being worked toward get their progress from
// the member's current weekly streak (the same number Home shows; null = unknown, so no progress is shown), and
// `nextUp` is the one or two closest to being earned (nearest by the share still to do; at most one streak badge,
// the nearest, so the list isn't "4 weeks" and "8 weeks" side by side).
export function composeBadges(answer: z.infer<typeof myBadgesRpcSchema>, streak: number | null): MyBadges {
  const items = answer.badges.map((item): BadgeItem => {
    const weeks = (streakBadgeWeeks as Record<string, number>)[item.id];
    if (item.earned || weeks === undefined || streak === null) return item;
    return { ...item, progress: { current: Math.min(streak, weeks), target: weeks, remaining: Math.max(weeks - streak, 0), unit: "weeks" } };
  });
  // A badge already reached but not recorded yet (the daily run records streak badges, with 0 left) isn't "next up".
  const open = items.filter((item) => !item.earned && item.progress !== null && item.progress.remaining > 0);
  const nearest = (a: BadgeItem, b: BadgeItem) => {
    const share = (item: BadgeItem) => item.progress!.remaining / item.progress!.target;
    return share(a) - share(b) || a.progress!.remaining - b.progress!.remaining || a.id.localeCompare(b.id);
  };
  const streaks = open.filter((item) => item.id in streakBadgeWeeks).sort(nearest).slice(0, 1);
  const others = open.filter((item) => !(item.id in streakBadgeWeeks));
  const nextUp = [...streaks, ...others].sort(nearest).slice(0, 2).map((item) => item.id);
  return { best: answer.best, newest: answer.newest, nextUp, badges: items };
}
