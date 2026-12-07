// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

// Home: signed out, the welcome splash is the front door (Nash, 7 Dec), decided on the server so nothing flashes.
const mocks = vi.hoisted(() => ({ progress: vi.fn(), badges: vi.fn(), redirect: vi.fn() }));
vi.mock("@/lib/member/progress.server", () => ({ getMemberProgress: mocks.progress }));
vi.mock("@/lib/badges/list.server", () => ({ loadBadges: mocks.badges }));
vi.mock("@/lib/request-time", () => ({ requestTime: () => Date.parse("2026-12-10T02:00:00Z") }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/components/home-dashboard", () => ({ HomeDashboard: ({ state }: { state?: string }) => <p>Home dashboard {state ?? "linked"}</p> }));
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
});
