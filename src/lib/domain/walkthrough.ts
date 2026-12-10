// "How to start": the animated walkthrough of Summer Survivor (rules from Evan's season, 4 Dec).
// The scenes, their words and their timing live here, in order; the screen only draws them.

export type SceneId = "season" | "checkin" | "goals" | "points" | "challenge" | "holiday" | "board" | "share";

export type Scene = {
  id: SceneId;
  // A short name for the progress bar and screen readers.
  name: string;
  // The caption, as real text on screen (and read out).
  caption: string;
  detail?: string;
  // How long the scene plays before the next one starts.
  ms: number;
};

// Slowed down on Nash's word (7 Dec: "too fast"): about 7 to 8 seconds a scene, the singlet scene longest, and
// everything inside a scene moves 1.5 times slower than at first. SLOW is the same number as --wt-slow in globals.css.
export const SLOW = 1.5;
const SINGLET_MS = 10_000;

export const SCENES: readonly Scene[] = [
  { id: "season", name: "The season", caption: "Summer Survivor: 6 weeks, Mon 7 Dec to Sun 17 Jan.", ms: 7500 },
  { id: "checkin", name: "Join and train", caption: "Join, then just train. Every gym or recovery visit counts automatically.", ms: 7500 },
  { id: "goals", name: "The singlet", caption: "Hit 20 sessions AND 600 points to earn the AHP Survivor singlet.", ms: SINGLET_MS },
  { id: "points", name: "Earning points", caption: "How you earn points: every visit counts, and some count for more.", ms: 9500 },
  { id: "challenge", name: "Weekly challenge", caption: "One challenge a week, 50 points each.", detail: "Week 1, Summer Benchmark: enter your 1,000 m row time.", ms: 8000 },
  { id: "holiday", name: "Holiday mode", caption: "Away? Switch on holiday mode and log a 20-minute workout.", ms: 8000 },
  { id: "board", name: "The board", caption: "Climb the board. Top 5 at the end win an AHP duffle bag.", ms: 7500 },
  { id: "share", name: "Share it", caption: "Share your progress and tag @assethp #summersurvivor.", detail: "Your singlet is waiting.", ms: 8000 },
];

// The ways to earn points, for the points scene (Nash, 7 Dec: after the 600 points, "show how a pt and physio is
// 50 points and say how social media post are 15"; he then chose to show the live numbers). These are the live
// settings on 7 Dec (settings: points_checkin, points_recovery, bonus_coaching_points, bonus_checkup_points; the
// season's share_points; challenges 50). If staff change one, change it here too. The clinic visit is a "check-up",
// never named, and "just for you" (Jimmy, 4 Dec): the rule is for everyone, nobody's own status is shown.
export const POINT_RULES = [
  { id: "gym", label: "Gym visit", rule: "Each day you train", points: 10 },
  { id: "recovery", label: "Recovery room", rule: "Each day you use it, on top of the visit", points: 15 },
  { id: "coaching", label: "1:1 coaching session", rule: "Once a week", points: 100 },
  { id: "checkup", label: "Check-up", rule: "Once a month, just for you", points: 50 },
  { id: "challenge", label: "Weekly challenge", rule: "One a week", points: 50 },
  { id: "share", label: "Share your progress", rule: "Tag @assethp, once a week", points: 10 },
] as const;

export const TOTAL_MS = SCENES.reduce((sum, scene) => sum + scene.ms, 0);

// Next or previous scene, stopping at both ends.
export const step = (index: number, by: 1 | -1): number => Math.min(Math.max(index + by, 0), SCENES.length - 1);

// Made-up names for the board scene. Never a real member.
export const SAMPLE_BOARD = [
  { rank: 1, name: "Riley P.", initial: "R", sessions: 31 },
  { rank: 2, name: "Casey L.", initial: "C", sessions: 29 },
  { rank: 3, name: "Morgan D.", initial: "M", sessions: 27 },
  { rank: 4, name: "Jordan K.", initial: "J", sessions: 26 },
  { rank: 5, name: "Taylor S.", initial: "T", sessions: 24 },
] as const;

// Has the member watched it, or put it away? Kept on this phone only. Storage can be blocked
// (private browsing, a locked-down browser): then we can't know, so the card keeps showing.
export const SEEN_KEY = "ahp-how-to-start";
export type Seen = "seen" | "dismissed" | null;
type Store = Pick<Storage, "getItem" | "setItem">;

function phoneStorage(): Store | undefined {
  try { return typeof window === "undefined" ? undefined : window.localStorage; } catch { return undefined; }
}

export function readSeen(storage: Store | undefined = phoneStorage()): Seen {
  try {
    const value = storage?.getItem(SEEN_KEY);
    return value === "seen" || value === "dismissed" ? value : null;
  } catch { return null; }
}

export function writeSeen(value: "seen" | "dismissed", storage: Store | undefined = phoneStorage()): void {
  try { storage?.setItem(SEEN_KEY, value); } catch { /* storage blocked: the card will show again, which is fine */ }
}

// Opened by itself once, on the first Home after joining (Nash, 7 Dec: "when fresh or first open and registered or
// signedup. show the how to and the rules immedietly"). Kept apart from SEEN_KEY: closing it early leaves the Start
// here card on Home, but it never opens by itself again on this phone. Storage blocked: we can't remember, so it
// doesn't open by itself at all (the card is still there), rather than every time.
export const AUTO_KEY = "ahp-how-to-start-auto";
export function shouldAutoOpen(storage: Store | undefined = phoneStorage()): boolean {
  try { return !!storage && readSeen(storage) === null && storage.getItem(AUTO_KEY) === null; } catch { return false; }
}
export function markAutoOpened(storage: Store | undefined = phoneStorage()): void {
  // When it opened, so the join popup can tell it opened during this visit and wait for the next one.
  try { storage?.setItem(AUTO_KEY, String(Date.now())); } catch { /* storage blocked: shouldAutoOpen already said no */ }
}
