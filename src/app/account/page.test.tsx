import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
const mocks = vi.hoisted(() => ({ session: vi.fn(), redirect: vi.fn(), membership: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getAccountSession: mocks.session }));
vi.mock("@/lib/member/account.server", () => ({ getMembershipStatus: mocks.membership }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
import AccountPage from "./page";
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const notLinked = { linked: false, linkIssue: null, canLink: false };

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
    mocks.membership.mockResolvedValue(notLinked);
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { name: "Your account" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Link my membership" })).toBeNull();
    expect(screen.getByText("member@example.test")).toBeTruthy();
    expect(screen.getByText("Not linked yet")).toBeTruthy();
    expect(screen.getByText(/Linking is coming next/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" }).closest("form")?.getAttribute("method")).toBe("post");
  });
  it("shows every badge as not earned, without the locked art", async () => {
    mocks.session.mockResolvedValue({ status: "signed_in", email: null });
    mocks.membership.mockResolvedValue(notLinked);
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    const items = screen.getAllByRole("listitem");
    expect(items).toHaveLength(11);
    expect(items.every((item) => item.textContent?.endsWith(", not earned yet"))).toBe(true);
    expect(document.querySelector('img[src="/badges/locked.webp"]')).toBeNull();
    expect(screen.queryByText(/Signed in as/)).toBeNull();
  });
  it("offers a same-site POST to link once ahp-sync is set up, and explains a reception case", async () => {
    mocks.session.mockResolvedValue({ status: "signed_in", email: "member@example.test" });
    mocks.membership.mockResolvedValue({ linked: false, linkIssue: "several", canLink: true });
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    const form = screen.getByRole("button", { name: "Link my membership" }).closest("form");
    expect(form?.getAttribute("action")).toBe("/api/account/link");
    expect(form?.getAttribute("method")).toBe("post");
    expect(screen.getByRole("alert").textContent).toContain("reception needs to link you");
  });
  it("shows the outcome of the last try over the stored one", async () => {
    mocks.session.mockResolvedValue({ status: "signed_in", email: "member@example.test" });
    mocks.membership.mockResolvedValue({ linked: false, linkIssue: "several", canLink: true });
    render(await AccountPage({ searchParams: Promise.resolve({ link: "unavailable" }) }));
    expect(screen.getByRole("alert").textContent).toContain("couldn’t reach the gym’s system");
  });
  it("shows a linked membership with the member's own number and no link button", async () => {
    mocks.session.mockResolvedValue({ status: "signed_in", email: "member@example.test" });
    mocks.membership.mockResolvedValue({ linked: true, memberNumber: "ASSE0001" });
    render(await AccountPage({ searchParams: Promise.resolve({ link: "linked" }) }));
    expect(screen.getByText("Linked")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Your membership is linked");
    expect(screen.getByText(/Member number ASSE0001/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Link my membership" })).toBeNull();
  });
  it("never reads membership for an unverifiable session", async () => {
    mocks.session.mockResolvedValue({ status: "unavailable" });
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    expect(mocks.membership).not.toHaveBeenCalled();
  });
});
