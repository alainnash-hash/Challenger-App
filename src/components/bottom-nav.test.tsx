import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const route = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));

import { BottomNav } from "./bottom-nav";

afterEach(cleanup);

describe("bottom navigation", () => {
  it.each([
    ["/", "Home"],
    ["/missions", "Missions"],
    ["/rewards", "Rewards"],
    ["/community", "Community"],
  ])("marks only %s as the current page", (pathname, label) => {
    route.pathname = pathname;
    render(<BottomNav />);
    const links = within(screen.getByRole("navigation", { name: "Main" })).getAllByRole("link");

    expect(links).toHaveLength(4);
    expect(screen.getByRole("link", { name: label }).getAttribute("aria-current")).toBe("page");
    expect(links.filter((link) => link.hasAttribute("aria-current"))).toHaveLength(1);
    expect(screen.getByRole("link", { name: label }).getAttribute("href")).toBe(pathname);
    expect(links.every((link) => link.querySelector("svg")?.getAttribute("aria-hidden") === "true")).toBe(true);
  });
});
