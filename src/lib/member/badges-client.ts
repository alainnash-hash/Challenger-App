import type { BadgeId } from "@/lib/domain/badges";

// The browser's side of the badges (Steve's badge_mark_seen). A plain result, never a throw, so a screen can
// carry on: if "seen" doesn't get through the card simply shows again next visit.
export type BadgesApi = { markSeen(id: BadgeId): Promise<{ ok: boolean }> };

export const badgesApi: BadgesApi = {
  async markSeen(id) {
    try {
      const response = await fetch("/api/badges/seen", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ badge: id }) });
      return { ok: response.ok };
    } catch {
      return { ok: false };
    }
  },
};
