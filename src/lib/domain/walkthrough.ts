// "How to start": the animated walkthrough of Summer Survivor (rules from Evan's season, 4 Dec).
// The scenes, their words and their timing live here, in order; the screen only draws them.

export type SceneId = "season" | "checkin" | "goals" | "challenge" | "holiday" | "board" | "share";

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
  { id: "challenge", name: "Weekly challenge", caption: "One challenge a week, 50 points each.", detail: "Week 1, Summer Benchmark: enter your 1,000 m row time.", ms: 8000 },
  { id: "holiday", name: "Holiday mode", caption: "Away? Switch on holiday mode and log a 20-minute workout.", ms: 8000 },
  { id: "board", name: "The board", caption: "Climb the board. Top 5 at the end win an AHP duffle bag.", ms: 7500 },
  { id: "share", name: "Share it", caption: "Share your progress and tag @assethp #summersurvivor.", detail: "Your singlet is waiting.", ms: 8000 },
];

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
