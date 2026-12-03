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
