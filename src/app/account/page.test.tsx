import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
const mocks = vi.hoisted(() => ({ session: vi.fn(), redirect: vi.fn(), membership: vi.fn(), badges: vi.fn(), benchmarks: vi.fn() }));
vi.mock("@/lib/auth/session", () => ({ getAccountSession: mocks.session }));
vi.mock("@/lib/member/account.server", () => ({ getMembershipStatus: mocks.membership }));
vi.mock("@/lib/badges/list.server", () => ({ loadBadges: mocks.badges }));
vi.mock("@/lib/member/benchmarks-flag.server", () => ({ benchmarksEnabled: mocks.benchmarks }));
vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));
import AccountPage from "./page";
afterEach(() => { cleanup(); vi.resetAllMocks(); });
// Badges are dark unless switched on: the page asks, and "off" means nothing is shown.
beforeEach(() => { mocks.badges.mockResolvedValue({ kind: "off" }); mocks.benchmarks.mockResolvedValue(false); });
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
    expect(screen.getByText(/Linking isn’t available right now/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Sign out" }).closest("form")?.getAttribute("method")).toBe("post");
  });
  it("shows no badges card (not even the old 'coming soon') while Badges is off", async () => {
    mocks.session.mockResolvedValue({ status: "signed_in", email: null });
    mocks.membership.mockResolvedValue(notLinked);
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    expect(screen.queryByRole("heading", { name: "Badges" })).toBeNull();
    expect(screen.queryByText(/Badges are coming soon/)).toBeNull();
    expect(screen.queryByRole("button", { name: "See all badges" })).toBeNull();
    expect(screen.queryByText(/Signed in as/)).toBeNull();
  });
  it("shows the badges strip once Badges is on and the member is linked", async () => {
    mocks.session.mockResolvedValue({ status: "signed_in", email: null });
    mocks.membership.mockResolvedValue(notLinked);
    mocks.badges.mockResolvedValue({ kind: "linked", data: { best: "streak-4", nextUp: ["streak-8"], badges: [
      { id: "streak-4", earned: true, earnedOn: "2026-12-20", seen: true, progress: null },
      { id: "streak-8", earned: false, earnedOn: null, seen: true, progress: { current: 6, target: 8, unit: "weeks" } },
    ] } });
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { name: "Badges" })).toBeTruthy();
    expect(screen.getByText("4-week streak")).toBeTruthy();
    expect(screen.getByText("2 more weeks")).toBeTruthy();
    expect(screen.getByRole("button", { name: "See all badges" })).toBeTruthy();
  });
  it("shows no badges card for a membership that isn't linked, or when they can't be read", async () => {
    mocks.session.mockResolvedValue({ status: "signed_in", email: null });
    mocks.membership.mockResolvedValue(notLinked);
    for (const kind of ["unlinked", "unavailable", "signed_out"]) {
      mocks.badges.mockResolvedValue({ kind });
      const view = render(await AccountPage({ searchParams: Promise.resolve({}) }));
      expect(screen.queryByRole("heading", { name: "Badges" })).toBeNull();
      view.unmount();
    }
  });
  it("offers a same-site POST to link once linking is on", async () => {
    mocks.session.mockResolvedValue({ status: "signed_in", email: "member@example.test" });
    mocks.membership.mockResolvedValue({ linked: false, linkIssue: null, canLink: true });
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    const form = screen.getByRole("button", { name: "Link my membership" }).closest("form");
    expect(form?.getAttribute("action")).toBe("/api/account/link");
    expect(form?.getAttribute("method")).toBe("post");
  });
  it.each(["several", "inactive"])("hides the Link button when only reception can help (%s)", async (linkIssue) => {
    mocks.session.mockResolvedValue({ status: "signed_in", email: "member@example.test" });
    mocks.membership.mockResolvedValue({ linked: false, linkIssue, canLink: true });
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    expect(document.querySelector(".account-notice")?.textContent).toMatch(/reception/);
    expect(screen.queryByRole("button", { name: "Link my membership" })).toBeNull();
  });
  it("disables the Link button after too many tries, and ignores odd outcome values", async () => {
    mocks.session.mockResolvedValue({ status: "signed_in", email: "member@example.test" });
    mocks.membership.mockResolvedValue({ linked: false, linkIssue: null, canLink: true });
    render(await AccountPage({ searchParams: Promise.resolve({ link: "limited" }) }));
    expect((screen.getByRole("button", { name: "Link my membership" }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    render(await AccountPage({ searchParams: Promise.resolve({ link: "__proto__" }) }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect((screen.getByRole("button", { name: "Link my membership" }) as HTMLButtonElement).disabled).toBe(false);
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
    expect(screen.getByRole("link", { name: "See your streak" }).getAttribute("href")).toBe("/");
  });
  it("never reads membership for an unverifiable session", async () => {
    mocks.session.mockResolvedValue({ status: "unavailable" });
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    expect(mocks.membership).not.toHaveBeenCalled();
  });
});

// Nash, 7 Dec: every benchmark but the week-1 row moved here from Missions.
describe("benchmarks on the account page", () => {
  it("shows them to a linked member when Benchmarks is on", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    mocks.session.mockResolvedValue({ status: "signed_in", email: null });
    mocks.membership.mockResolvedValue({ linked: true, memberNumber: "X100" });
    mocks.benchmarks.mockResolvedValue(true);
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("heading", { name: "Benchmarks" })).toBeTruthy();
    vi.unstubAllGlobals();
  });
  it("hides them when Benchmarks is off, or the member isn't linked", async () => {
    mocks.session.mockResolvedValue({ status: "signed_in", email: null });
    mocks.membership.mockResolvedValue({ linked: true, memberNumber: "X100" });
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    expect(screen.queryByRole("heading", { name: "Benchmarks" })).toBeNull();
    cleanup();
    mocks.membership.mockResolvedValue(notLinked);
    mocks.benchmarks.mockResolvedValue(true);
    render(await AccountPage({ searchParams: Promise.resolve({}) }));
    expect(screen.queryByRole("heading", { name: "Benchmarks" })).toBeNull();
  });
});
