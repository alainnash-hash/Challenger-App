// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { profileFromRows } from "@/lib/domain/profile";

const mocks = vi.hoisted(() => ({ progress: vi.fn(), badges: vi.fn() }));
vi.mock("@/lib/member/progress.server", () => ({ getMemberProgress: mocks.progress }));
vi.mock("@/lib/badges/list.server", () => ({ loadBadges: mocks.badges }));
vi.mock("@/lib/profile/profile.server", () => ({ loadMyProfile: async () => null }));
vi.mock("@/lib/request-time", () => ({ requestTime: () => Date.parse("2026-12-10T02:00:00Z") }));
import YouPage from "./page";

afterEach(() => { cleanup(); vi.resetAllMocks(); });
const profile = profileFromRows({ days: [], away: [], settings: { timezone: "Australia/Sydney", core_checkins_per_week: 3 }, now: Date.parse("2026-12-10T02:00:00Z") });
const linkedBadges = { kind: "linked", data: { best: "streak-4", nextUp: ["streak-8"], badges: [
  { id: "streak-4", earned: true, earnedOn: "2026-12-20", seen: true, progress: null },
  { id: "streak-8", earned: false, earnedOn: null, seen: true, progress: { current: 6, target: 8, unit: "weeks" } },
] } };
beforeEach(() => { mocks.progress.mockResolvedValue({ kind: "linked", profile, home: { displayName: "Sam" } }); });

// Nash, 7 Dec: Badges get their own card near the top of the profile, out of "Account and membership".
describe("Badges on You", () => {
  it("shows the earned badges and the next one with its progress, above the training, once Badges is on", async () => {
    mocks.badges.mockResolvedValue(linkedBadges);
    render(await YouPage());
    const badges = screen.getByRole("heading", { name: "Badges" });
    expect(screen.getByText("4-week streak")).toBeTruthy();
    expect(screen.getByText("2 more weeks")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "8-week streak progress" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "See all badges" })).toBeTruthy();
    // Near the top: before the week ring and the Account and membership link.
    const ring = screen.getByRole("img", { name: /sessions this week/ });
    expect(badges.compareDocumentPosition(ring) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(badges.compareDocumentPosition(screen.getByRole("link", { name: "Account and membership" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows no badges card while Badges is off, or for a member who isn't linked or can't be read", async () => {
    for (const kind of ["off", "unlinked", "unavailable", "signed_out"]) {
      mocks.badges.mockResolvedValue({ kind });
      const view = render(await YouPage());
      expect(screen.queryByRole("heading", { name: "Badges" })).toBeNull();
      view.unmount();
    }
  });

  it("an unlinked member sees the empty You screen and no badges", async () => {
    mocks.progress.mockResolvedValue({ kind: "unlinked" });
    mocks.badges.mockResolvedValue({ kind: "unlinked" });
    render(await YouPage());
    expect(screen.queryByRole("heading", { name: "Badges" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Your training, at a glance" })).toBeTruthy();
  });
});
