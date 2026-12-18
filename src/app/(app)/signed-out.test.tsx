// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { NextRequest } from "next/server";

// QA, 11 Dec: signed out, You, Missions, Rewards, Prizes and Community said "Link your gym membership…" instead of
// sending the visitor to sign in. The proxy now redirects the tabs as it does Home, and each page catches a session
// that ended between the two checks. A signed-in member who isn't linked still sees the link prompt.
const mocks = vi.hoisted(() => ({
  progress: vi.fn(), community: vi.fn(), redirect: vi.fn(), updateSession: vi.fn(),
}));
vi.mock("@/lib/member/progress.server", () => ({ getMemberProgress: mocks.progress }));
vi.mock("@/lib/member/community.server", () => ({ getCommunity: mocks.community }));
vi.mock("@/lib/member/leaderboard.server", () => ({ getBoard: async () => ({ kind: "unlinked" }) }));
vi.mock("@/lib/member/prizes.server", () => ({ getPrizeFacts: async () => ({}) }));
vi.mock("@/lib/member/referral-invites.server", () => ({ getBringAFriend: async () => ({ kind: "off" }), bringAFriendPoints: async () => null }));
vi.mock("@/lib/member/benchmarks-flag.server", () => ({ benchmarksEnabled: async () => false }));
vi.mock("@/lib/badges/list.server", () => ({ loadBadges: async () => ({ kind: "off" }) }));
vi.mock("@/lib/profile/profile.server", () => ({ loadMyProfile: async () => null }));
vi.mock("@/lib/request-time", () => ({ requestTime: () => Date.parse("2026-12-11T02:00:00Z") }));
vi.mock("@/lib/supabase/proxy", () => ({ updateSession: mocks.updateSession }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect, useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/components/action-notice", () => ({ ActionNotice: () => null }));
vi.mock("@/components/walkthrough/start-here", () => ({ HowItWorksButton: () => null }));
import YouPage from "./you/page";
import MissionsPage from "./missions/page";
import RewardsPage from "./rewards/page";
import CommunityPage from "./community/page";
import { proxy } from "@/proxy";

afterEach(() => { cleanup(); vi.resetAllMocks(); });
const params = { searchParams: Promise.resolve({}) };
const pages = [
  ["You", () => YouPage()],
  ["Missions", () => MissionsPage(params)],
  ["Rewards", () => RewardsPage(params)],
  ["Community", () => CommunityPage(params)],
] as const;

describe.each(pages)("%s", (_name, page) => {
  it("sends anyone signed out to sign in", async () => {
    mocks.progress.mockResolvedValue({ kind: "signed_out" });
    mocks.community.mockResolvedValue({ kind: "signed_out" });
    mocks.redirect.mockImplementation(() => { throw new Error("fixture-redirect"); });
    await expect(page()).rejects.toThrow("fixture-redirect");
    expect(mocks.redirect).toHaveBeenCalledWith("/join");
  });
  it("keeps a signed-in member who isn't linked on the page, with the link prompt", async () => {
    mocks.progress.mockResolvedValue({ kind: "unlinked", linkIssue: null });
    mocks.community.mockResolvedValue({ kind: "unlinked" });
    render(await page());
    expect(mocks.redirect).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: "Open your account" }).getAttribute("href")).toBe("/account");
  });
});

describe("the proxy", () => {
  const request = (path: string) => ({ nextUrl: new URL(`http://127.0.0.1:3100${path}`), headers: new Headers() }) as unknown as NextRequest;
  it.each(["/", "/you", "/missions", "/rewards", "/prizes", "/community"])("sends a signed-out visitor on %s to /join", async (path) => {
    mocks.updateSession.mockResolvedValue(new Response(null) as never);
    await proxy(request(path));
    expect(mocks.updateSession.mock.calls[0]![2]).toEqual({ signedOutTo: "/join" });
  });
  it.each(["/join", "/account", "/recovery", "/recipes/dubai-choc-cream-of-rice"])("leaves %s to the page itself", async (path) => {
    mocks.updateSession.mockResolvedValue(new Response(null) as never);
    await proxy(request(path));
    expect(mocks.updateSession.mock.calls[0]![2]).toEqual({});
  });
});
