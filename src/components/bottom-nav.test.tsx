import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const route = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));
// Records how each tab link asks to be prefetched.
const links = vi.hoisted(() => ({ prefetch: [] as unknown[] }));
vi.mock("next/link", () => ({ default: ({ prefetch, children, ...props }: { prefetch?: unknown; children: React.ReactNode; href: string }) => { links.prefetch.push(prefetch); return <a {...props}>{children}</a>; } }));

import { BottomNav } from "./bottom-nav";

afterEach(cleanup);

describe("bottom navigation", () => {
  // Nash, 8 Dec: "switching tabs and opening. how do we make it instant". Each tab comes in advance with its data.
  // Nash, 8 Dec: "lets do 2 first". 25 members opening at once queued for ~55 s on Vercel with every tab's data loaded
  // in advance; Home and Missions (the likely next tab) keep their data, Rewards and Community load it on the tap.
  it("prefetches Home and Missions with their member data, Rewards and Community without", () => {
    links.prefetch.length = 0;
    render(<BottomNav />);
    expect(links.prefetch).toEqual([true, true, undefined, undefined]);
  });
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
