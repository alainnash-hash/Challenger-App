import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
const mocks = vi.hoisted(() => ({ session: vi.fn(), redirect: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getVerifiedSession: mocks.session }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
import AccountPage from "./page";
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("private account page", () => {
  it("redirects a signed-out visitor without rendering private content", async () => {
    mocks.session.mockResolvedValue("signed_out");
    mocks.redirect.mockImplementation(() => { throw new Error("fixture-redirect"); });
    await expect(AccountPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("fixture-redirect");
    expect(mocks.redirect).toHaveBeenCalledWith("/join");
  });
  it("shows a retry without authorizing an unverifiable session", async () => {
    mocks.session.mockResolvedValue("unavailable");
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("alert").textContent).toContain("couldn’t verify");
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
  });
  it("shows only account status and a POST sign-out, without granting membership", async () => {
    mocks.session.mockResolvedValue("signed_in");
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { name: "You’re signed in" })).toBeTruthy();
    expect(screen.getByText(/Gym membership linking is coming next/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" }).closest("form")?.getAttribute("method")).toBe("post");
  });
});
