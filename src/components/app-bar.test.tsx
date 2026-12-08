import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { AppBar } from "./app-bar";

afterEach(cleanup);

describe("top bar", () => {
  it("shows the logo linking home and the You button", () => {
    render(<AppBar />);
    expect(screen.getByRole("link", { name: "Asset Health & Performance home" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: "You" }).getAttribute("href")).toBe("/you");
  });
  // Nash, 8 Dec: the new photo showed on You "but still a default photo when i go back to home on the top right".
  it("puts the member's face in the You button when one is given", () => {
    render(<AppBar face={<span data-testid="face" />} />);
    const you = screen.getByRole("link", { name: "You" });
    expect(you.querySelector("[data-testid=face]")).toBeTruthy();
    expect(you.querySelector("svg")).toBeNull();
  });
  it("offers a close button instead on a page opened from the bar", () => {
    render(<AppBar closeHref="/" />);
    expect(screen.getByRole("link", { name: "Close" }).getAttribute("href")).toBe("/");
    expect(screen.queryByRole("link", { name: "You" })).toBeNull();
  });
});
