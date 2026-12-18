import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import TermsPage from "./terms/page";
import PrivacyPage from "./privacy/page";

// The sign-in screen says "By continuing you agree to our Terms and Privacy Policy" (Nash, 8 Dec: "lets make one
// you draft it"). Both pages open signed out, link to each other, and carry the maker's credit, small.
afterEach(cleanup);

describe.each([
  ["Terms", TermsPage, "Terms of use", "/privacy"],
  ["Privacy", PrivacyPage, "Privacy Policy", "/terms"],
])("%s page", (_name, Page, heading, other) => {
  it("has its heading, a way back, the other page and the small credit", () => {
    render(<Page />);
    expect(screen.getByRole("heading", { level: 1, name: heading })).toBeTruthy();
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toContain("/join");
    expect(hrefs).toContain(other);
    expect(screen.getByText("Made by nashalino.work").closest("small")).toBeTruthy();
  });
});

describe("privacy page", () => {
  it("names who holds the data and how to reach the gym", () => {
    render(<PrivacyPage />);
    expect(screen.getByText(/Supabase/)).toBeTruthy();
    expect(screen.getByText(/Vercel/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "support@assethealthandperformance.com.au" }).getAttribute("href")).toBe("mailto:support@assethealthandperformance.com.au");
  });
});

// Nash, 11 Dec: "Rewrite page to match". The board and TV are on by default (20261210040000) with "Hide me" in
// Community; birthdays come from the gym's records with no switch; recovery logs and private points are described.
describe("privacy page, 11 Dec", () => {
  it("says the board is on by default, where to hide, and never that it's off unless chosen", () => {
    render(<PrivacyPage />);
    const text = document.body.textContent ?? "";
    expect(text).toContain("Last updated 18 December 2026");
    expect(text).not.toMatch(/off unless you choose|only if you turn that on/);
    expect(text).toContain("unless you untick “Show me on the gym board & TV”");
    expect(text).toContain("in Community, on the Board tab, with “Hide me”");
    expect(text).toContain("There's no setting in the app to turn it off.");
    expect(text).toMatch(/member number, the day, how you logged it \(app or QR code\) and the time/);
    expect(text).toContain("never show on the board or the TV");
    // Nash, 15 Dec: PT counts on the board; check-ups and physio-only days stay private.
    expect(text).toContain("Points from 1:1 coaching (PT) and coach-set workouts count on the board and the TV like any other points.");
    expect(text).not.toContain("points from 1:1 coaching and check-up bonuses, coach-set workouts");
    // Nash, 17 Dec ("Yes, 60 days max"): Bring a friend v2 keeps the friend's details so the gym can follow up.
    expect(text).toContain("a friend's first and last name, email and mobile");
    expect(text).toContain("so the gym can contact them about joining, with their OK");
    expect(text).toContain("The member who invited them sees their first name only");
    expect(text).toContain("erased after 60 days if they don't join");
    expect(text).toContain("The gym keeps the enquiry in its contact system.");
    expect(text).not.toContain("We don't contact your friend and we don't ask for their details.");
    expect(text).not.toContain("the name you type for each friend");
  });
});
