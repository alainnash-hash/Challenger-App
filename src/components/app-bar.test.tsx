import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { AppBar } from "./app-bar";

afterEach(cleanup);

describe("top bar", () => {
  it("shows the logo linking home and the account button", () => {
    render(<AppBar />);
    expect(screen.getByRole("link", { name: "Asset Health & Performance home" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: "Account" }).getAttribute("href")).toBe("/account");
  });
  it("offers a close button instead on a page opened from the bar", () => {
    render(<AppBar closeHref="/" />);
    expect(screen.getByRole("link", { name: "Close" }).getAttribute("href")).toBe("/");
    expect(screen.queryByRole("link", { name: "Account" })).toBeNull();
  });
});
