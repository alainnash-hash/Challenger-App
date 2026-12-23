import { z } from "zod";

const count = z.number().int().nonnegative().safe();

// Display inputs for the Rewards screen. The future server adapter fills these
// from the points ledger, the member's streak and the staff-run rewards list;
// nothing here is an ahp-sync shape or an authorisation boundary.
export const rewardsDashboardSchema = z.object({
  // A ledger sum: normally positive, but corrections may take it below zero.
  points: z.number().int().safe(),
  // "season": the running season's total (Nash, 23 Dec: one number everywhere); "all": every point ever.
  pointsScope: z.enum(["season", "all"]).default("all"),
  weeklyStreak: count,
  // Guaranteed streak rewards, e.g. 4, 8 and 12 weeks.
  milestones: z.array(z.object({
    weeks: z.number().int().positive().safe(),
    reward: z.string().trim().min(1).max(40),
    // claimed: handed over at reception; earned: reached, waiting to be collected.
    claimed: z.boolean(),
    earned: z.boolean().optional(),
  }).strict()).max(6).refine((list) => list.every((item, index) => index === 0 || item.weeks > list[index - 1]!.weeks), "Milestones must be in increasing order of weeks.").default([]),
  // Rewards earned and not yet collected (streak milestones, the gym goal):
  // the member shows this at reception and staff mark it given (Nash, 4 Dec).
  ready: z.array(z.object({
    reward: z.string().trim().min(1).max(80),
    why: z.string().trim().min(1).max(60),
  }).strict()).max(12).default([]),
  shop: z.array(z.object({
    id: z.string().trim().min(1).max(64),
    name: z.string().trim().min(1).max(40),
    cost: z.number().int().positive().safe(),
    // How the item card is drawn: a product photo, the guest-pass ticket, or the PT tile.
    look: z.enum(["photo", "pass", "pt"]),
    // Photos are served by this app only (the script policy allows no other source).
    image: z.string().regex(/^\/[A-Za-z0-9/_.-]+$/).max(200).optional(),
    alt: z.string().trim().max(120).optional(),
  }).strict().refine((item) => item.look !== "photo" || (item.image && item.alt), "A photo item needs an image and its description.")).max(24).default([]),
}).strict();

export type RewardsDashboardData = z.infer<typeof rewardsDashboardSchema>;
// What members see for a streak reward until Nash names them (7 Dec).
export const STREAK_REWARD = "Reward";
export type MilestoneState = "claimed" | "ready" | "next" | "locked";

// Claimed rewards stay claimed; one earned but not yet collected is "ready";
// the first not reached is "next"; the rest wait.
export function milestoneStates(milestones: RewardsDashboardData["milestones"]): MilestoneState[] {
  let nextFound = false;
  return milestones.map((milestone) => {
    if (milestone.claimed) return "claimed";
    if (milestone.earned) return "ready";
    if (nextFound) return "locked";
    nextFound = true;
    return "next";
  });
}

// How far along the track the streak is, from 0 to 1 (capped at the last milestone).
export function streakTrackRatio(weeklyStreak: number, milestones: RewardsDashboardData["milestones"]): number {
  const last = milestones.at(-1)?.weeks;
  if (!last) return 0;
  return Math.min(Math.max(weeklyStreak, 0) / last, 1);
}

// Weeks still to go before the next unclaimed reward; zero once it is reachable.
export function weeksToNext(weeklyStreak: number, milestones: RewardsDashboardData["milestones"]): { reward: string; at: number; weeks: number } | null {
  const index = milestoneStates(milestones).indexOf("next");
  if (index < 0) return null;
  const next = milestones[index]!;
  return { reward: next.reward, at: next.weeks, weeks: Math.max(next.weeks - weeklyStreak, 0) };
}

// Whether the member's balance covers an item, and how many points are missing.
export function shopItemState(points: number, cost: number): { affordable: boolean; short: number } {
  return points >= cost ? { affordable: true, short: 0 } : { affordable: false, short: cost - Math.max(points, 0) };
}
