import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

// /join: a signed-in member skips straight to Home; everyone else starts on
// "Join Summer Survivor", or on the email screen after a failed sign-in link.
const mocks = vi.hoisted(() => ({ session: vi.fn(), redirect: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/session", () => ({ getAccountSession: mocks.session }));
vi.mock("@/lib/auth/env", () => ({ getAuthEnv: () => ({ emailEnabled: true, siteUrl: "https://rewards.example.test" }) }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
vi.mock("@/components/underwater-logo", () => ({ UnderwaterLogo: () => null }));
import JoinPage from "./page";
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("join page", () => {
  it("sends a member who is already signed in straight Home", async () => {
    mocks.session.mockResolvedValue({ status: "signed_in", email: "member@example.test" });
    mocks.redirect.mockImplementation(() => { throw new Error("fixture-redirect"); });
    await expect(JoinPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("fixture-redirect");
    expect(mocks.redirect).toHaveBeenCalledWith("/");
  });
  it.each(["signed_out", "unavailable"])("starts on Join Summer Survivor when the session is %s", async (status) => {
    mocks.session.mockResolvedValue({ status });
    render(await JoinPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { level: 1, name: "Join Summer Survivor" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Join Summer Survivor" })).toBeTruthy();
    expect(mocks.redirect).not.toHaveBeenCalled();
  });
  it("after a failed sign-in link, says so and opens on the email screen", async () => {
    mocks.session.mockResolvedValue({ status: "signed_out" });
    render(await JoinPage({ searchParams: Promise.resolve({ error: "invalid_link" }) }));
    expect(screen.getByRole("alert").textContent).toContain("Request a new code");
    expect(screen.getByLabelText("Email address")).toBeTruthy();
  });
  it("tells a member they're signed out on this device", async () => {
    mocks.session.mockResolvedValue({ status: "signed_out" });
    render(await JoinPage({ searchParams: Promise.resolve({ status: "signed_out" }) }));
    expect(screen.getAllByRole("status").some((el) => el.textContent?.includes("signed out on this device"))).toBe(true);
  });
});
