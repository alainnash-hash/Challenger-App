import { badges, type BadgeId, type BadgeItem, type BadgeProgress } from "./badges";

// Badges as the member sees them (Nash, 7 Dec): the ones earned, the ones closest to being earned, a "new badge"
// card the first time one is earned, and the full set with the unearned dimmed. The server decides what is earned
// and when (my_badges(), Steve's shapes in ./badges) and sends ids, dates and progress; every word is here.
export type BadgeStatus = BadgeItem;
type Count = Pick<BadgeProgress, "current" | "target" | "unit"> & { remaining?: number };

const order = Object.keys(badges) as BadgeId[];
const position = (id: BadgeId) => order.indexOf(id);

export const badgeName = (id: BadgeId) => badges[id];

// What each badge is for, from the rules the database uses (Steve, 7 Dec). Every number but the streak's own comes from
// the badge's progress (its target), never from here.
export function badgeHow(badge: Pick<BadgeStatus, "id" | "progress">) {
  const target = badge.progress?.target;
  const streak = /^streak-(\d+)$/.exec(badge.id);
  if (streak) return `Keep your weekly streak going for ${streak[1]} weeks. Holiday weeks are protected.`;
  switch (badge.id) {
    case "first-post": return "Make your first post in Community. Replies don’t count.";
    case "contributor": return target ? `Make ${target} posts in Community. Replies don’t count.` : "Keep posting in Community. Replies don’t count.";
    case "summer-survivor":
      return target ? `Reach ${target} sessions${badge.progress?.also ? ` and ${badge.progress.also.target} points` : ""} in Summer Survivor.` : "Make it through Summer Survivor.";
    case "monthly-challenge":
      return target ? `Help the gym hit its monthly goal, with at least ${target} visits of your own that month.` : "Help the gym hit its monthly goal with visits of your own.";
    case "core-mission": return target ? `Meet your core check-in target in ${target} different weeks. They don’t have to be in a row.` : "Meet your core check-in target in lots of different weeks.";
    case "early-bird": return target ? `Check in at the gym or recovery before 7am on ${target} different days.` : "Check in at the gym or recovery before 7am, on different days.";
    default: return "Keep training and it will unlock.";
  }
}

// The earned ones, newest first.
export const earnedBadges = (list: readonly BadgeStatus[]) =>
  list.filter((badge) => badge.earned).sort((a, b) => (b.earnedOn ?? "").localeCompare(a.earnedOn ?? "") || position(a.id) - position(b.id));

export const ratio = (progress: Count) => Math.min(1, Math.max(0, progress.current / progress.target));

// "2 more weeks", "1 more week", "5 more sessions".
export function remainingText(progress: Count) {
  const left = Math.max(0, Math.ceil(progress.remaining ?? progress.target - progress.current));
  const unit = progress.unit.trim();
  const noun = left === 1 && unit.endsWith("s") ? unit.slice(0, -1) : unit;
  return `${left} more ${noun}`;
}

type WithProgress = BadgeStatus & { progress: Count };

// The one or two closest to being earned. The server names them (nextUp); without that, not earned and with
// progress, nearest the target first (then fewest left).
export function nextUp(list: readonly BadgeStatus[], serverIds: readonly BadgeId[] = [], count = 2): WithProgress[] {
  const usable = (badge: BadgeStatus | undefined): badge is WithProgress => !!badge && !badge.earned && badge.progress !== null && badge.progress.current < badge.progress.target;
  if (serverIds.length > 0) {
    const byId = new Map(list.map((badge) => [badge.id, badge]));
    const named = serverIds.map((id) => byId.get(id)).filter(usable);
    if (named.length > 0) return named.slice(0, count);
  }
  return list.filter(usable)
    .sort((a, b) => ratio(b.progress) - ratio(a.progress) || (a.progress.target - a.progress.current) - (b.progress.target - b.progress.current) || position(a.id) - position(b.id))
    .slice(0, count);
}

// The full grid: earned first (newest first), then the locked ones in the usual order.
export function allBadges(list: readonly BadgeStatus[]) {
  const byId = new Map(list.map((badge) => [badge.id, badge]));
  const everything = order.map((id) => byId.get(id) ?? { id, earned: false, earnedOn: null, seen: true, progress: null } satisfies BadgeStatus);
  return [...earnedBadges(everything), ...everything.filter((badge) => !badge.earned)];
}

// The "New badge" queue: earned and not yet seen, oldest first, one at a time.
export const unseenQueue = (list: readonly BadgeStatus[]) =>
  list.filter((badge) => badge.earned && !badge.seen).sort((a, b) => (a.earnedOn ?? "").localeCompare(b.earnedOn ?? "") || position(a.id) - position(b.id));

const long = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
// "7 December 2026"
export const earnedDate = (date: string) => long.format(new Date(`${date}T00:00:00Z`));
