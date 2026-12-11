import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import NotFound from "./not-found";

// QA, 11 Dec: a branded 404 with the way back Home (Next's own page was blocked by the style policy).
afterEach(cleanup);

describe("404 page", () => {
  it("says the page isn't there, shows the AHP mark and links back to Home", () => {
    render(<NotFound />);
    expect(screen.getByRole("heading", { level: 1, name: "Page not found" })).toBeTruthy();
    expect(screen.getByRole("img", { name: "Asset Health & Performance" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to Home" }).getAttribute("href")).toBe("/");
  });
  it("has no inline style element (the style policy only allows the app's stylesheet and nonce'd tags)", () => {
    const { container } = render(<NotFound />);
    expect(container.querySelector("style")).toBeNull();
  });
});
