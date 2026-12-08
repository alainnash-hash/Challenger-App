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
