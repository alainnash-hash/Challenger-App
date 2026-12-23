// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

// Home: signed out, the welcome splash is the front door (Nash, 7 Dec), decided on the server so nothing flashes.
const mocks = vi.hoisted(() => ({ progress: vi.fn(), badges: vi.fn(), redirect: vi.fn(), recovery: vi.fn(), friendPoints: vi.fn() }));
vi.mock("@/lib/member/progress.server", () => ({ getMemberProgress: mocks.progress }));
vi.mock("@/lib/badges/list.server", () => ({ loadBadges: mocks.badges }));
vi.mock("@/lib/recovery/member", () => ({ loadRecoveryToday: mocks.recovery }));
vi.mock("@/lib/member/referral-invites.server", () => ({ bringAFriendPoints: mocks.friendPoints }));
vi.mock("@/components/bring-a-friend-fix-notice", () => ({ BringAFriendFixNotice: ({ points }: { points: number | null }) => <p>Fix notice {String(points)}</p>,
  FIX_NOTICE_KEY: "notice:bring-a-friend-link-fixed", FIX_NOTICE_UNTIL: "2027-01-03T13:00:00Z" }));
vi.mock("@/components/recovery-missed-notice", () => ({ RecoveryMissedNotice: ({ show, after }: { show: boolean; after?: string }) =>
  <p>Recovery note {String(show)} after {after ?? "none"}</p> }));
vi.mock("@/components/recovery-log", () => ({ RecoveryLog: ({ initial }: { initial: string }) => <p>Recovery tap {initial}</p> }));
vi.mock("@/lib/request-time", () => ({ requestTime: () => Date.parse("2026-12-10T02:00:00Z") }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/components/home-dashboard", () => ({ HomeDashboard: ({ state, recovery }: { state?: string; recovery?: React.ReactNode }) => <><p>Home dashboard {state ?? "linked"}</p>{recovery}</> }));
vi.mock("@/components/action-notice", () => ({ ActionNotice: () => null }));
import HomePage from "./page";

afterEach(() => { cleanup(); vi.resetAllMocks(); });
const page = () => HomePage({ searchParams: Promise.resolve({}) });

describe("Home", () => {
  it("sends anyone signed out to the welcome splash", async () => {
    mocks.progress.mockResolvedValue({ kind: "signed_out" });
    mocks.badges.mockResolvedValue({ kind: "off" });
    mocks.redirect.mockImplementation(() => { throw new Error("fixture-redirect"); });
    await expect(page()).rejects.toThrow("fixture-redirect");
    expect(mocks.redirect).toHaveBeenCalledWith("/join");
  });
  it.each([["unlinked", "empty"], ["unavailable", "error"]])("keeps a signed-in member who is %s on Home", async (kind, state) => {
    mocks.progress.mockResolvedValue({ kind });
    mocks.badges.mockResolvedValue({ kind: "off" });
    render(await page());
    expect(screen.getByText(`Home dashboard ${state}`)).toBeTruthy();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
  // "I used the recovery room today" (Nash, 11 Dec): only for a member whose plan has the Recovery Room (never staff).
  it.each([["open", true], ["logged", true], ["not_eligible", false], ["staff", false], ["not_linked", false], ["unavailable", false]])(
    "recovery state %s: the tap shows = %s", async (state, shown) => {
      mocks.progress.mockResolvedValue({ kind: "linked", home: {} });
      mocks.badges.mockResolvedValue({ kind: "off" });
      mocks.recovery.mockResolvedValue(state);
      render(await page());
      expect(screen.queryByText(`Recovery tap ${state}`) !== null).toBe(shown);
    });
  // Nash, 23 Dec: the note about the broken share link, for linked members only (it hides itself while the card is off).
  it("tells a linked member about the fixed invite link, and nobody else", async () => {
    mocks.badges.mockResolvedValue({ kind: "off" });
    mocks.friendPoints.mockResolvedValue(200);
    mocks.progress.mockResolvedValue({ kind: "linked", home: {} });
    render(await page());
    expect(screen.getByText("Fix notice 200")).toBeTruthy();
    cleanup();
    mocks.progress.mockResolvedValue({ kind: "unlinked" });
    render(await page());
    expect(screen.queryByText(/Fix notice/)).toBeNull();
  });

  // Nash, 23 Dec: the missed recovery days note, for Recovery Room plans only, after the invite link note is read.
  it("gives the missed recovery days note to Recovery Room members, after the invite link note", async () => {
    mocks.badges.mockResolvedValue({ kind: "off" });
    mocks.progress.mockResolvedValue({ kind: "linked", home: {} });
    mocks.recovery.mockResolvedValue("open");
    mocks.friendPoints.mockResolvedValue(200);
    render(await page());
    expect(screen.getByText("Recovery note true after notice:bring-a-friend-link-fixed")).toBeTruthy();
    cleanup();
    mocks.friendPoints.mockResolvedValue(null);
    mocks.recovery.mockResolvedValue("not_eligible");
    render(await page());
    expect(screen.getByText("Recovery note false after none")).toBeTruthy();
    cleanup();
    mocks.progress.mockResolvedValue({ kind: "unlinked" });
    render(await page());
    expect(screen.queryByText(/Recovery note/)).toBeNull();
  });
});
