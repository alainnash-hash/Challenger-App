import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
import { CommunityBoard } from "./community-board";
import type { Board } from "@/lib/member/leaderboard.server";

afterEach(cleanup);

// Synthetic names.
const others = ["Jess", "Rico", "Mia"].map((name, index) => ({ rank: index + 1, name, initial: name[0]!, sessions: 5 - index, points: (5 - index) * 20, me: false }));
const board = (optedIn: boolean, me = { rank: 14 as number | null, name: "Sam", initial: "S", sessions: 1, points: 10, me: true }): Board => ({
  optedIn,
  season: { startsOn: "2026-12-07", endsOn: "2027-01-25", prize: null },
  week: { start: "2026-12-14", end: "2026-12-20", preseason: false },
  weekRows: [...others, me],
  seasonRows: [{ ...others[0]!, sessions: 12, points: 240 }, { ...me, rank: 20, sessions: 3, points: 30 }],
  winners: { weekStart: "2026-12-07", rows: [{ rank: 1, name: "Jess", initial: "J", points: 100, me: false }] },
});

describe("Community board", () => {
  it("shows the season, then this week, on one page: the season with its podium, this week as a plain list, and your own place", () => {
    render(<CommunityBoard board={board(false)} />);
    expect(screen.queryByRole("button", { name: "Season" })).toBeNull();
    const season = screen.getByRole("region", { name: "Season" });
    const week = screen.getByRole("region", { name: "This week" });
    expect(within(season).getByText("7 Dec – 25 Jan")).toBeTruthy();
    // The season podium: Jess on top, an open 2nd and 3rd; you at 20th below.
    expect(within(season).getByRole("list", { name: "Top 3" }).textContent).toContain("Jess");
    expect(within(season).getByLabelText("2nd: open")).toBeTruthy();
    expect(within(season).getByLabelText("20th")).toBeTruthy();
    // This week: no podium (Nash, 7 Dec), just the list: Jess 1st, Rico 2nd, Mia 3rd, you at 14th.
    expect(within(week).queryByRole("list", { name: "Top 3" })).toBeNull();
    expect(within(week).getByLabelText("1st")).toBeTruthy();
    expect(within(week).getByLabelText("3rd")).toBeTruthy();
    expect(within(week).getByLabelText("14th")).toBeTruthy();
    expect(within(week).getByText("The top 3 this week win bonus points.")).toBeTruthy();
    // One short line on what counts (Nash, 8 Dec: "lessen the descriptions"; 15 Dec: PT counts on the board).
    expect(screen.getByText("PT and coach workouts count here. Check-ups are just for you.")).toBeTruthy();
  });
  it("in the pre-season, this week is practice and the season hasn't started", () => {
    render(<CommunityBoard board={{ ...board(false), week: { start: "2026-12-04", end: "2026-12-06", preseason: true }, seasonRows: [] }} />);
    expect(screen.getByRole("region", { name: "Pre-season practice" })).toBeTruthy();
    expect(screen.getByText("Practice only: no bonus points this week.")).toBeTruthy();
    expect(screen.getByText("Starts 7 Dec")).toBeTruthy();
    expect(screen.getByText(/The season count starts Mon 7 Dec\./)).toBeTruthy();
  });
  // QA, 11 Dec: the start day came from the code, not the season. Another season says its own day.
  it("in the pre-season, says the season's own start day", () => {
    render(<CommunityBoard board={{ ...board(false), season: { startsOn: "2027-03-01", endsOn: "2027-04-11", prize: null },
      week: { start: "2027-02-26", end: "2027-02-28", preseason: true }, seasonRows: [] }} />);
    expect(screen.getByText(/The season count starts Mon 1 Mar\./)).toBeTruthy();
    expect(screen.queryByText(/starts Mon 7 Dec/)).toBeNull();
  });
  it("a hidden member sees their place and a way to show themselves", () => {
    render(<CommunityBoard board={board(false)} />);
    expect(screen.getByText(/You’re hidden\. Only you see your place \(20th\)/)).toBeTruthy();
    const show = screen.getByRole("button", { name: "Show me on the board" });
    expect(show.closest("form")?.getAttribute("action")).toBe("/api/community/board");
    expect((show.closest("form")?.querySelector("input[name=show]") as HTMLInputElement).value).toBe("1");
  });
  it("a shown member can hide again", () => {
    render(<CommunityBoard board={board(true)} />);
    expect(screen.getByText("Everyone can see you on the board as Sam.")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Hide me" }).closest("form")?.querySelector("input[name=show]") as HTMLInputElement).value).toBe("0");
  });
  it("shows last week's winners with their bonus", () => {
    render(<CommunityBoard board={board(true)} />);
    const winners = screen.getByRole("region", { name: "Last week’s winners" });
    expect(winners.textContent).toContain("Jess");
    expect(winners.textContent).toContain("+100");
  });
  it("someone not in Survivor is told how to get on the board", () => {
    render(<CommunityBoard board={{ ...board(false), weekRows: others, seasonRows: others }} />);
    expect(screen.getByText("Join Summer Survivor on Home to get on the board.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show me on the board" })).toBeNull();
  });
});

// Staff "use app, never compete" (Nash, 8 Dec); coaches are named to match the Community label ("just add coach").
describe("a coach on the board", () => {
  it("says coaches don't rank, with no button to show or hide and no join prompt", () => {
    render(<CommunityBoard board={{ ...board(false), coach: true, weekRows: others, seasonRows: others }} />);
    expect(screen.getByText("Staff don’t rank on the board. Your points still count for you.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Show me|Hide me/ })).toBeNull();
    expect(screen.queryByText("Join Summer Survivor on Home to get on the board.")).toBeNull();
  });
});

// "Near you" (Nash, 15 Dec: "yes on all"): past the top 10, the two places above and below your own, with how far
// behind the next person you are.
describe("near you", () => {
  const row = (rank: number, name: string, points: number, me = false) => ({ rank, name, initial: name[0]!, sessions: 3, points, me });
  const top = Array.from({ length: 10 }, (_, i) => row(i + 1, `Top${i + 1}`, 500 - i * 20));
  const near = [row(12, "Priya", 402), row(13, "Sam K", 395), row(14, "Jo", 390, true), row(15, "Dan", 381), row(16, "Mia", 377)];
  const withNear = (rows: ReturnType<typeof row>[]): Board => ({ ...board(true), week: null, winners: null, seasonRows: rows });
  it("breaks after the top 10 with Near you, lists your neighbours in order and says how far behind the next one you are", () => {
    render(<CommunityBoard board={withNear([...top, ...near])} />);
    const season = screen.getByRole("region", { name: "Season" });
    const items = [...season.querySelectorAll(".board-list li")];
    expect(items.map((li) => li.querySelector(".board-rank")?.textContent)).toEqual(["4", "5", "6", "7", "8", "9", "10", "12", "13", "14", "15", "16"]);
    expect(items.filter((li) => li.hasAttribute("data-gap")).map((li) => li.getAttribute("data-gap"))).toEqual(["near"]);
    expect(items[7]!.textContent).toContain("Priya");
    expect(within(season).getByText("5 points behind Sam K.")).toBeTruthy();
  });
  it("inside the top 10 there is no break; level on points says nothing", () => {
    render(<CommunityBoard board={withNear([...top.slice(0, 4), row(5, "Jo", 420, true), ...top.slice(5)])} />);
    const season = screen.getByRole("region", { name: "Season" });
    expect(season.querySelector("[data-gap]")).toBeNull();
    expect(within(season).getByText("20 points behind Top4.")).toBeTruthy();
    cleanup();
    render(<CommunityBoard board={withNear([row(1, "Ana", 100), row(2, "Jo", 100, true)])} />);
    expect(screen.queryByText(/points behind/)).toBeNull();
  });
  it("with nobody near (only your own row past the top 10) keeps the plain dots break", () => {
    render(<CommunityBoard board={withNear([...top, row(14, "Jo", 390, true)])} />);
    const season = screen.getByRole("region", { name: "Season" });
    expect([...season.querySelectorAll("[data-gap]")].map((li) => li.getAttribute("data-gap"))).toEqual(["dots"]);
  });
});
