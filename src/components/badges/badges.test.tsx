// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { BadgesApi } from "@/lib/member/badges-client";
import type { BadgeStatus } from "@/lib/domain/badge-view";
import type { BadgeProgress } from "@/lib/domain/badges";
import { BadgesStrip } from "./badges-strip";
import { HomeDashboard } from "../home-dashboard";
import { NewBadgeCard } from "./new-badge-card";

afterEach(() => { cleanup(); document.documentElement.style.overflow = ""; });

const badge = (id: BadgeStatus["id"], extra: Partial<BadgeStatus> = {}): BadgeStatus => ({ id, earned: false, earnedOn: null, seen: true, progress: null, ...extra });
const earned = (id: BadgeStatus["id"], earnedOn: string, extra: Partial<BadgeStatus> = {}) => badge(id, { earned: true, earnedOn, ...extra });
const prog = (current: number, target: number, unit: BadgeProgress["unit"] = "weeks", also?: BadgeProgress): BadgeProgress => ({ current, target, remaining: target - current, unit, ...(also ? { also: { current: also.current, target: also.target, remaining: also.remaining, unit: also.unit } } : {}) });
const api = (): BadgesApi => ({ markSeen: vi.fn(async () => ({ ok: true })) });

describe("the New badge card on Home", () => {
  it("shows nothing when there is nothing unseen", () => {
    render(<NewBadgeCard badges={[earned("streak-4", "2026-12-20"), badge("streak-8", { progress: prog(6, 8) })]} api={api()} />);
    expect(screen.queryByText(/New badge/)).toBeNull();
    expect(screen.queryByRole("button", { name: "Got it" })).toBeNull();
  });

  it("shows the badge, its name and what it was for", () => {
    render(<NewBadgeCard badges={[earned("streak-4", "2026-12-20", { seen: false })]} api={api()} />);
    expect(screen.getByText("New badge")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "4-week streak" })).toBeTruthy();
    expect(screen.getByText("Keep your weekly streak going for 4 weeks. Holiday weeks are protected.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "See my badges" }).getAttribute("href")).toBe("/account");
    expect(document.querySelector('img[src="/badges/streak-4.webp"]')).toBeTruthy();
  });

  it("dismisses with 'Got it', telling the server, and brings up the next one: oldest first, one at a time", () => {
    const badges = [earned("streak-4", "2026-12-20", { seen: false }), earned("first-post", "2026-12-08", { seen: false }), earned("early-bird", "2026-12-21", { seen: false, progress: null })];
    const client = api();
    render(<NewBadgeCard badges={badges} api={client} />);
    expect(screen.getByText("New badge · 1 of 3")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "First post" })).toBeTruthy();
    expect(screen.getAllByRole("heading")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(client.markSeen).toHaveBeenCalledWith("first-post");
    expect(screen.getByText("New badge · 2 of 3")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "4-week streak" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(client.markSeen).toHaveBeenLastCalledWith("streak-4");
    expect(screen.getByRole("heading", { name: "Early bird" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(client.markSeen).toHaveBeenCalledTimes(3);
    expect(screen.queryByText(/New badge/)).toBeNull();
  });

  it("carries on even if the server doesn't answer", async () => {
    const client: BadgesApi = { markSeen: vi.fn(async () => ({ ok: false })) };
    render(<NewBadgeCard badges={[earned("streak-4", "2026-12-20", { seen: false })]} api={client} />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Got it" })); });
    expect(screen.queryByText(/New badge/)).toBeNull();
  });

  it("the card's own words never say how many days or posts without the badge's number", () => {
    render(<NewBadgeCard badges={[earned("contributor", "2026-12-20", { seen: false, progress: prog(10, 10, "posts") })]} api={api()} />);
    expect(screen.getByText("Make 10 posts in Community. Replies don’t count.")).toBeTruthy();
  });
});

const sample: BadgeStatus[] = [
  earned("streak-4", "2026-12-20"), earned("first-post", "2026-12-08"),
  badge("streak-8", { progress: prog(6, 8) }), badge("contributor", { progress: prog(1, 10, "posts") }),
  badge("summer-survivor", { progress: prog(6, 20, "sessions", prog(120, 600, "points")) }),
];

describe("the badges strip on Account", () => {
  it("shows the count, the earned badges and the closest next, with how far to go", () => {
    render(<BadgesStrip badges={sample} nextUpIds={["streak-8", "contributor"]} />);
    expect(screen.getByLabelText("2 of 11 earned")).toBeTruthy();
    const row = document.querySelector(".bdg-row")!;
    expect([...row.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["4-week streak", "First post"]);
    expect(screen.getByText("Next up")).toBeTruthy();
    expect(screen.getByText("2 more weeks")).toBeTruthy();
    expect(screen.getByText("9 more posts")).toBeTruthy();
    const bar = screen.getByRole("progressbar", { name: "8-week streak progress" });
    expect(bar.getAttribute("aria-valuenow")).toBe("6");
    expect(bar.getAttribute("aria-valuemax")).toBe("8");
  });

  it("with no badges yet, says so kindly, and still shows what's next", () => {
    render(<BadgesStrip badges={[badge("streak-4", { progress: prog(1, 4) })]} />);
    expect(screen.getByLabelText("0 of 11 earned")).toBeTruthy();
    expect(screen.getByText("No badges yet.")).toBeTruthy();
    expect(screen.getByText("3 more weeks")).toBeTruthy();
  });

  it("opens a detail sheet for an earned badge: how it's earned and the date", () => {
    render(<BadgesStrip badges={sample} />);
    fireEvent.click(screen.getByRole("button", { name: "4-week streak" }));
    const dialog = screen.getByRole("dialog", { name: "4-week streak" });
    expect(within(dialog).getByText("Keep your weekly streak going for 4 weeks. Holiday weeks are protected.")).toBeTruthy();
    expect(within(dialog).getByText("20 December 2026")).toBeTruthy();
    expect(document.documentElement.style.overflow).toBe("hidden");
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("opens a detail sheet for a next-up badge with its progress, and Summer Survivor's second number", () => {
    render(<BadgesStrip badges={sample} nextUpIds={["summer-survivor", "streak-8"]} />);
    fireEvent.click(screen.getByRole("button", { name: /Summer Survivor/ }));
    const dialog = screen.getByRole("dialog", { name: "Summer Survivor" });
    expect(within(dialog).getByText("Reach 20 sessions and 600 points in Summer Survivor.")).toBeTruthy();
    expect(within(dialog).getByText("Not earned yet")).toBeTruthy();
    expect(within(dialog).getByText("14 more sessions")).toBeTruthy();
    expect(within(dialog).getByText("And 480 more points.")).toBeTruthy();
  });

  it("'See all badges' shows all 11, the unearned dimmed and read as not earned, and each opens its sheet with a way back", () => {
    render(<BadgesStrip badges={sample} />);
    fireEvent.click(screen.getByRole("button", { name: "See all badges" }));
    const dialog = screen.getByRole("dialog", { name: "All badges" });
    const tiles = within(dialog).getAllByRole("button").filter((button) => button.classList.contains("bdg-tile"));
    expect(tiles).toHaveLength(11);
    expect(tiles.filter((tile) => tile.hasAttribute("data-locked"))).toHaveLength(9);
    expect(tiles[0]!.textContent).toBe("4-week streak");
    expect(within(dialog).getAllByText(", not earned yet")).toHaveLength(9);
    expect(dialog.querySelectorAll('img[data-locked]')).toHaveLength(9);
    expect(document.querySelector('img[src="/badges/locked.webp"]')).toBeNull();
    fireEvent.click(within(dialog).getByRole("button", { name: /Early bird/ }));
    const detail = screen.getByRole("dialog", { name: "Early bird" });
    expect(within(detail).getByText("Not earned yet")).toBeTruthy();
    expect(within(detail).getByText("Check in at the gym or recovery before 7am, on different days.")).toBeTruthy();
    fireEvent.click(within(detail).getByRole("button", { name: "All badges" }));
    expect(screen.getByRole("dialog", { name: "All badges" })).toBeTruthy();
  });

  it("keeps Escape working and gives focus back to what opened the sheet", () => {
    render(<BadgesStrip badges={sample} />);
    const tile = screen.getByRole("button", { name: "First post" });
    tile.focus();
    fireEvent.click(tile);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(tile);
  });
});

describe("no dead clicks", () => {
  it("every badge, the next-up cards and See all are buttons that open something", () => {
    render(<BadgesStrip badges={sample} nextUpIds={["streak-8", "contributor"]} />);
    const strip = screen.getByRole("heading", { name: "Badges" }).closest("section")!;
    const buttons = within(strip).getAllByRole("button");
    expect(buttons).toHaveLength(2 + 2 + 1);
    for (const button of buttons) {
      fireEvent.click(button);
      expect(screen.getByRole("dialog")).toBeTruthy();
      fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
      expect(screen.queryByRole("dialog")).toBeNull();
    }
  });
});

describe("on Home", () => {
  const home = { displayName: "Sam", weeklyStreak: 2, points: 10, history: [], core: { completed: 1, target: 3, days: [true, false, false, false, false, false, false] }, entitlements: { recovery_access: false, included_coaching_per_week: 0 }, bonusMissions: [] };
  it("puts the New badge card right under the greeting, only for a linked member", () => {
    render(<HomeDashboard data={home} top={<NewBadgeCard badges={[earned("streak-4", "2026-12-20", { seen: false })]} api={api()} />} />);
    const card = screen.getByText("New badge");
    const greeting = screen.getByRole("heading", { name: "Hi, Sam" });
    expect(greeting.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();
    render(<HomeDashboard top={<NewBadgeCard badges={[earned("streak-4", "2026-12-20", { seen: false })]} api={api()} />} />);
    expect(screen.queryByText("New badge")).toBeNull();
  });
});
