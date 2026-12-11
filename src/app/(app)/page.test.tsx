// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

// Home: signed out, the welcome splash is the front door (Nash, 7 Dec), decided on the server so nothing flashes.
const mocks = vi.hoisted(() => ({ progress: vi.fn(), badges: vi.fn(), redirect: vi.fn(), recovery: vi.fn() }));
vi.mock("@/lib/member/progress.server", () => ({ getMemberProgress: mocks.progress }));
vi.mock("@/lib/badges/list.server", () => ({ loadBadges: mocks.badges }));
vi.mock("@/lib/recovery/member", () => ({ loadRecoveryToday: mocks.recovery }));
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
});
