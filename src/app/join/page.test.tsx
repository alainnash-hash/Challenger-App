import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

// /join is the welcome splash (Nash, 7 Dec): a signed-in member skips straight to Home; everyone else gets the
// splash with Join and Log in, or the email screen after a failed sign-in link. Its words follow the season.
const mocks = vi.hoisted(() => ({ session: vi.fn(), redirect: vi.fn(), now: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", () => ({ getAccountSession: mocks.session }));
vi.mock("@/lib/auth/env", () => ({ getAuthEnv: () => ({ emailEnabled: true, siteUrl: "https://rewards.example.test" }) }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-nonce": "fixture-nonce" }) }));
vi.mock("@/lib/request-time", () => ({ requestTime: mocks.now }));
import JoinPage from "./page";
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const SUMMER = Date.parse("2026-12-07T09:00:00+11:00");
const AFTER = Date.parse("2027-02-01T09:00:00+11:00");

describe("join page", () => {
  it("sends a member who is already signed in straight Home", async () => {
    mocks.session.mockResolvedValue({ status: "signed_in", email: "member@example.test" });
    mocks.redirect.mockImplementation(() => { throw new Error("fixture-redirect"); });
    await expect(JoinPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("fixture-redirect");
    expect(mocks.redirect).toHaveBeenCalledWith("/");
  });
  it.each(["signed_out", "unavailable"])("shows the welcome splash when the session is %s", async (status) => {
    mocks.session.mockResolvedValue({ status });
    mocks.now.mockReturnValue(SUMMER);
    const { container } = render(await JoinPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { level: 1, name: "Survive the summer. Earn your rewards." })).toBeTruthy();
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Join Summer Survivor", "I’m already a member, log in"]);
    expect(screen.getByRole("img", { name: "Asset Health & Performance" })).toBeTruthy();
    // The short-version check runs before first paint, under this request's script nonce.
    const gate = container.querySelector("script");
    expect(gate?.getAttribute("nonce")).toBe("fixture-nonce");
    expect(gate?.textContent).toContain("ahp_welcome_seen");
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
  it("after the summer, says Train. Earn. Get rewarded. and Join AHP Rewards", async () => {
    mocks.session.mockResolvedValue({ status: "signed_out" });
    mocks.now.mockReturnValue(AFTER);
    render(await JoinPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { level: 1, name: "Train. Earn. Get rewarded." })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Join AHP Rewards" })).toBeTruthy();
  });
  it("after a failed sign-in link, says so and opens on the email screen", async () => {
    mocks.session.mockResolvedValue({ status: "signed_out" });
    mocks.now.mockReturnValue(SUMMER);
    render(await JoinPage({ searchParams: Promise.resolve({ error: "invalid_link" }) }));
    expect(screen.getByRole("alert").textContent).toContain("Request a new code");
    expect(screen.getByLabelText("Email address")).toBeTruthy();
  });
  // QA, 11 Dec: from the recovery room QR, say what happens once they're signed in; nothing like it otherwise.
  it("from the recovery room QR, says today's visit is logged once they sign in, on every step", async () => {
    mocks.session.mockResolvedValue({ status: "signed_out" });
    mocks.now.mockReturnValue(SUMMER);
    const line = "Sign in and we’ll log today’s recovery room visit for you.";
    render(await JoinPage({ searchParams: Promise.resolve({ then: "recovery" }) }));
    expect(screen.getByText(line).getAttribute("role")).toBe("status");
    fireEvent.click(screen.getByRole("button", { name: "I’m already a member, log in" }));
    expect(screen.getByText(line)).toBeTruthy();
    cleanup();
    render(await JoinPage({ searchParams: Promise.resolve({}) }));
    expect(screen.queryByText(/recovery room/)).toBeNull();
  });
  it("tells a member they're signed out on this device", async () => {
    mocks.session.mockResolvedValue({ status: "signed_out" });
    mocks.now.mockReturnValue(SUMMER);
    render(await JoinPage({ searchParams: Promise.resolve({ status: "signed_out" }) }));
    expect(screen.getAllByRole("status").some((el) => el.textContent?.includes("signed out on this device"))).toBe(true);
  });
  it.each(["Join Summer Survivor", "I’m already a member, log in"])("drops the signed-out line once %s is tapped (Nash, 7 Dec)", async (button) => {
    mocks.session.mockResolvedValue({ status: "signed_out" });
    mocks.now.mockReturnValue(SUMMER);
    render(await JoinPage({ searchParams: Promise.resolve({ status: "signed_out" }) }));
    fireEvent.click(screen.getByRole("button", { name: button }));
    expect(screen.getByLabelText("Email address")).toBeTruthy();
    expect(screen.queryByText(/signed out on this device/)).toBeNull();
  });
});
