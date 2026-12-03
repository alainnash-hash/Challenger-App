import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
const mocks = vi.hoisted(() => ({ session: vi.fn(), redirect: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getAccountSession: mocks.session }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
import AccountPage from "./page";
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("private account page", () => {
  it("redirects a signed-out visitor without rendering private content", async () => {
    mocks.session.mockResolvedValue({ status: "signed_out" });
    mocks.redirect.mockImplementation(() => { throw new Error("fixture-redirect"); });
    await expect(AccountPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("fixture-redirect");
    expect(mocks.redirect).toHaveBeenCalledWith("/join");
  });
  it("shows a retry without authorizing an unverifiable session", async () => {
    mocks.session.mockResolvedValue({ status: "unavailable" });
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("alert").textContent).toContain("couldn’t verify");
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull();
    expect(screen.queryByText(/Signed in as/)).toBeNull();
  });
  it("shows the member's own email, an unlinked membership and a POST sign-out", async () => {
    mocks.session.mockResolvedValue({ status: "signed_in", email: "member@example.test" });
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { name: "Your account" })).toBeTruthy();
    expect(screen.getByText("member@example.test")).toBeTruthy();
    expect(screen.getByText("Not linked yet")).toBeTruthy();
    expect(screen.getByText(/Linking is coming next/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" }).closest("form")?.getAttribute("method")).toBe("post");
  });
  it("shows every badge as not earned, without the locked art", async () => {
    mocks.session.mockResolvedValue({ status: "signed_in", email: null });
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(11);
    expect(items.every((item) => item.textContent?.endsWith(", not earned yet"))).toBe(true);
    expect(document.querySelector('img[src="/badges/locked.webp"]')).toBeNull();
    expect(screen.queryByText(/Signed in as/)).toBeNull();
  });
});
