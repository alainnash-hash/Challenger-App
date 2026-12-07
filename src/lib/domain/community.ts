import { z } from "zod";
import { badgeSchema } from "./badges";

const count = z.number().int().nonnegative().safe();
const colour = z.enum(["lime", "blue", "orange", "grey"]);
const person = {
  // What other members see: a nickname or first name plus initial, never a full name.
  name: z.string().trim().min(1).max(40),
  initials: z.string().trim().min(1).max(3),
  colour: colour.default("grey"),
  // One earned badge, shown after the name.
  badge: badgeSchema.optional(),
  // Their profile photo, through the app's own route (Nash, 7 Dec); the initial shows without one. /sample/*.svg is the
  // drawn sample face for design review (never a real person's photo).
  // Staff and the not-competing list (Nash, 8 Dec: "just add coach"): a small Coach label after the name.
  coach: z.literal(true).optional(),
  avatar: z.string().regex(/^\/(api\/profile\/photo\/[0-9a-f-]{36}|sample\/[a-z-]+\.svg)$/).optional(),
};
const isoTime = z.iso.datetime({ offset: true });

// Display inputs for the Community screen. The future server adapter builds
// these from posts members chose to share; it must leave out anything private
// (physio and coaching never appear; shared counts use countsPublicly in ./attendance). Not an ahp-sync shape or an access check.
export const communitySchema = z.object({
  goal: z.object({
    month: z.string().trim().min(1).max(20),
    current: count,
    target: z.number().int().positive().safe(),
    yours: count,
    reward: z.string().trim().min(1).max(80),
    // Visits a member needs that month to share the reward (Nash, 4 Dec: 4+).
    minVisits: z.number().int().positive().safe().optional(),
  }).strict().nullable().default(null),
  posts: z.array(z.object({
    id: z.string().trim().min(1).max(64),
    author: z.object(person).strict(),
    postedAt: isoTime,
    // milestone: an automatic shout-out ("hit an 8-week streak"); post and question: written by the member.
    kind: z.enum(["milestone", "post", "question"]),
    text: z.string().trim().min(1).max(600),
    detail: z.string().trim().max(120).optional(),
    // id: the photo's own id, for "Remove photo" on your own post. state: held = waiting for staff (only the poster sees it).
    photo: z.object({
      src: z.string().regex(/^\/[A-Za-z0-9/_.-]+$/).max(200), alt: z.string().trim().min(1).max(160),
      id: z.string().regex(/^[A-Za-z0-9-]{8,64}$/).optional(), state: z.enum(["live", "held"]).default("live"),
    }).strict().optional(),
    highFives: count,
    // From the real feed: whether it is the viewer's own post, whether they
    // high-fived it, and the Survivor mission it completed.
    mine: z.boolean().default(false),
    highFived: z.boolean().default(false),
    mission: z.string().trim().min(1).max(80).optional(),
    replies: z.array(z.object({ ...person, id: z.string().trim().min(1).max(64), postedAt: isoTime, text: z.string().trim().min(1).max(400), mine: z.boolean().default(false) }).strict()).max(50).default([]),
    // All visible comments; replies holds the latest 20.
    replyCount: count.optional(),
  }).strict()).max(50).default([]),
}).strict();

export type CommunityData = z.infer<typeof communitySchema>;

// "now", "5m", "2h", "3d", then a date: short, like the mockup ("2h ago").
export function timeAgo(then: string, now: number, timeZone: string): string {
  const seconds = Math.max(0, Math.floor((now - Date.parse(then)) / 1000));
  if (seconds < 60) return "now";
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h`;
  if (seconds < 7 * 86_400) return `${Math.floor(seconds / 86_400)}d`;
  return new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone }).format(new Date(then));
}

// Share of the gym goal reached, for the bar (0 to 1); the count itself is shown as is.
export function goalRatio(current: number, target: number): number {
  return target > 0 ? Math.min(Math.max(current, 0) / target, 1) : 0;
}
