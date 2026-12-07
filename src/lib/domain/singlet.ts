import { pointsReached } from "./season-goal";

// The Survivor singlet (Nash, 4 Dec): everyone who reaches the season target
// gets one, and gives their size once they've reached it. The size values are
// the ones in the season_members.singlet_size check constraint and in
// set_singlet_size (migration 20261205120000); singlet.test.ts reads that
// migration, so the two can't drift apart.
export const singletCuts = [
  { id: "mens", label: "Men’s", sizes: ["xs", "s", "m", "l", "xl", "2xl", "3xl"] },
  { id: "womens", label: "Women’s", sizes: ["xs", "s", "m", "l", "xl", "2xl"] },
] as const;

export const singletSizeValues: string[] = singletCuts.flatMap((cut) => cut.sizes.map((size) => `${cut.id}-${size}`));
export const isSingletSize = (value: unknown): value is string => typeof value === "string" && singletSizeValues.includes(value);

export const singletSizeLabel = (value: string) => {
  const cut = singletCuts.find((candidate) => value.startsWith(`${candidate.id}-`));
  return cut ? `${cut.label} ${value.slice(cut.id.length + 1).toUpperCase()}` : value;
};

// Reached means the member's own count is at the target, from week 1 on (the
// pre-season is practice and its days don't count, so nobody reaches it there).
// Evan's season needs the points target too (set_singlet_size checks both).
export const singletReached = (season: { joined: boolean; week: number; sessions: number; target: number; points?: number | null; targetPoints?: number }) =>
  season.joined && season.week >= 1 && season.sessions >= season.target && pointsReached(season);

// What set_singlet_size answered (migration 20261208040000: the pre-order), as the route passes
// it on (see src/lib/survivor/singlet-action.ts), in plain words for the member. The
// "existing copy" lines are the ones the rest of Survivor already uses. 'saved' replaces the old
// 'size_saved', and there is no 'not_reached' any more: anyone joined can ask for a size, and
// they can change it until the season's order cut-off, after which 'locked' (a first pick still goes through).
export const singletMessages: Record<string, { text: string; tone: "good" | "info" }> = {
  saved: { text: "Size saved.", tone: "good" },
  // Staff use the app but never win the singlet (Nash, 8 Dec: "use app, never compete").
  staff: { text: "Coaches don’t get the singlet.", tone: "info" },
  locked: { text: "Sizes are locked now, the order has gone in. Please ask reception if yours needs changing.", tone: "info" },
  not_current: { text: "Your membership isn’t current, so Survivor is paused. Please see reception.", tone: "info" },
  not_linked: { text: "Link your membership first", tone: "info" },
  not_joined: { text: "Join Survivor first", tone: "info" },
  not_running: { text: "Summer Survivor isn’t running right now.", tone: "info" },
  invalid: { text: "Pick a size from the list.", tone: "info" },
  limited: { text: "That’s a lot at once. Please wait a minute.", tone: "info" },
  unavailable: { text: "That didn’t go through. Please try again.", tone: "info" },
};
export const singletOutcomes = Object.keys(singletMessages);

export function singletMessage(outcome: string, target?: number) {
  const message = Object.hasOwn(singletMessages, outcome) ? singletMessages[outcome]! : singletMessages.unavailable!;
  // The target comes from the season, never from this copy.
  return target === undefined ? message : { ...message, text: message.text.replace("at 21 yet", `at ${target} yet`) };
}
