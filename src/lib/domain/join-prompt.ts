import { AUTO_KEY, shouldAutoOpen } from "./walkthrough";

// The join popup on Home (Nash, 10 Dec via Jimmy: "can you just ask them in the rewards app when they opened it to
// join like a popup"). "Not now" puts it away for 3 days, remembered on this phone only.
export const JOIN_PROMPT_KEY = "ahp-join-prompt-until";
export const JOIN_PROMPT_SNOOZE_MS = 3 * 86_400_000;
type Store = Pick<Storage, "getItem" | "setItem">;
type JoinSeason = { joined: boolean; lapsed?: boolean; coach?: boolean; endsOn?: string };

function phoneStorage(): Store | undefined {
  try { return typeof window === "undefined" ? undefined : window.localStorage; } catch { return undefined; }
}

// Linked, in the season, not in yet, and the season not over. Never staff: they don't compete (they can still join
// from the Summer Survivor card).
export const joinPromptEligible = (season: JoinSeason, today: string) =>
  !season.joined && !season.lapsed && !season.coach && !(season.endsOn && today > season.endsOn);

// Whether to ask on this visit. Not when the walkthrough is opening by itself now, or already did during this
// visit (walkthrough first, the popup on the next open); not while "Not now" lasts; and not if this phone can't
// remember a "Not now" (storage blocked), rather than asking on every open.
export function shouldAskToJoin(now: number, storage: Store | undefined = phoneStorage(),
  visitStartedAt: number = typeof performance === "undefined" ? 0 : performance.timeOrigin): boolean {
  try {
    if (!storage || shouldAutoOpen(storage)) return false;
    if (Number(storage.getItem(AUTO_KEY)) >= visitStartedAt) return false;
    return !(Number(storage.getItem(JOIN_PROMPT_KEY) ?? 0) > now);
  } catch { return false; }
}

export function snoozeJoinPrompt(now: number, storage: Store | undefined = phoneStorage()): void {
  try { storage?.setItem(JOIN_PROMPT_KEY, String(now + JOIN_PROMPT_SNOOZE_MS)); } catch { /* blocked: it won't ask again anyway */ }
}
