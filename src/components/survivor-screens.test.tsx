import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
import { HomeDashboard } from "./home-dashboard";
import { SurvivorMissions } from "./survivor-missions";
import { CommunityFeed } from "./community-feed";
import { ActionNotice } from "./action-notice";
import { feedToCommunity } from "@/lib/member/community.server";

afterEach(cleanup);

// Synthetic season data, as survivorProgress builds it.
const season = {
  label: "Summer season", name: "Summer Survivor", week: 2, weeks: 7, sessions: 3, target: 12, reward: null,
  joined: true, running: true, startsOn: "2026-12-07", lapsed: false,
  mission: { id: "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21", title: "A summer recipe", body: "Share a summer recipe.", place: "app" as const, points: 40, done: false },
  share: { points: 10, claimed: false },
  holiday: { on: false, weeksUsed: 0, weeksMax: 2, awayThisWeek: 0, awayMax: 3, loggedToday: false },
};

describe("Summer Survivor on Home", () => {
  it("asks to join, with the reward coming soon", () => {
    render(<HomeDashboard data={{ weeklyStreak: 0, points: 0, core: null, season: { ...season, joined: false } }} />);
    const join = screen.getByRole("button", { name: "Join Survivor" });
    expect(join.closest("form")?.getAttribute("action")).toBe("/api/survivor/join");
    expect(screen.getByText("Survivor reward: coming soon")).toBeTruthy();
  });
  it("shows progress once joined, and the start date before it begins", () => {
    render(<HomeDashboard data={{ weeklyStreak: 0, points: 0, core: null, season }} />);
    expect(screen.getByText("3 of 12 sessions")).toBeTruthy();
    cleanup();
    render(<HomeDashboard data={{ weeklyStreak: 0, points: 0, core: null, season: { ...season, running: false, week: 1 } }} />);
    expect(screen.getByText(/Starts Mon,? 7 Dec/)).toBeTruthy();
  });
});

describe("Summer Survivor pre-season", () => {
  it("says the pre-season is practice and when the count starts", () => {
    render(<HomeDashboard data={{ weeklyStreak: 0, points: 0, core: null, season: { ...season, week: 0, weekOneOn: "2026-12-07" } }} />);
    expect(screen.getByText(/^Pre-season is practice\. Your count starts Mon,? 7 Dec\.$/)).toBeTruthy();
  });
});

describe("Summer Survivor on Missions", () => {
  it("sends an app mission to Community, tagged with the mission", () => {
    render(<SurvivorMissions season={season} />);
    expect(screen.getByRole("link", { name: "Post in Community" }).getAttribute("href")).toBe(`/community?mission=${season.mission.id}`);
    expect(screen.getByText("+40")).toBeTruthy();
  });
  it("marks a gym mission done with a form, and shows when it's done", () => {
    render(<SurvivorMissions season={{ ...season, mission: { ...season.mission, place: "gym" } }} />);
    const button = screen.getByRole("button", { name: "Mark as done" });
    expect(button.closest("form")?.getAttribute("action")).toBe("/api/survivor/gym-mission");
    cleanup();
    render(<SurvivorMissions season={{ ...season, mission: { ...season.mission, done: true } }} />);
    expect(screen.getByText("Done this week")).toBeTruthy();
  });
  it("holiday mode: a switch to slide on, then a pass with stamps up to the cap", () => {
    render(<SurvivorMissions season={season} />);
    const off = screen.getByRole("switch", { name: "Holiday mode, off. Turn on" });
    expect(off.getAttribute("aria-checked")).toBe("false");
    expect((off.closest("form")?.querySelector("input[name=on]") as HTMLInputElement).value).toBe("1");
    cleanup();
    render(<SurvivorMissions season={{ ...season, holiday: { ...season.holiday, on: true, weeksUsed: 1, awayThisWeek: 1, from: "2026-12-07", to: "2026-12-13" } }} />);
    expect(screen.getByRole("img", { name: "1 of 3 away workouts this week" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Log it" }).closest("form")?.getAttribute("action")).toBe("/api/survivor/away");
    expect(screen.getByText(/Mon,? 7 Dec/)).toBeTruthy();
    // With a workout logged this week, it can't be switched off.
    expect(screen.queryByRole("switch")).toBeNull();
    cleanup();
    render(<SurvivorMissions season={{ ...season, holiday: { ...season.holiday, on: true, awayThisWeek: 0 } }} />);
    expect(screen.getByRole("switch", { name: "Holiday mode, on. Turn off" }).getAttribute("aria-checked")).toBe("true");
    cleanup();
    render(<SurvivorMissions season={{ ...season, holiday: { ...season.holiday, on: true, awayThisWeek: 3 } }} />);
    expect(screen.queryByRole("button", { name: "Log it" })).toBeNull();
    expect(screen.getByText("All 3 away workouts logged this week.")).toBeTruthy();
  });
  it("offers share with its points, and says when it's claimed", () => {
    render(<SurvivorMissions season={season} />);
    expect(screen.getByRole("button", { name: "Share to your story" })).toBeTruthy();
    cleanup();
    render(<SurvivorMissions season={{ ...season, share: { points: 10, claimed: true } }} />);
    expect(screen.getByText(/Shared this week/)).toBeTruthy();
  });
  it("asks to join first, and pauses everything for a lapsed membership", () => {
    render(<SurvivorMissions season={{ ...season, joined: false }} />);
    expect(screen.getByRole("button", { name: "Join Survivor" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Post in Community" })).toBeNull();
    cleanup();
    render(<SurvivorMissions season={{ ...season, lapsed: true, mission: null }} />);
    expect(screen.getByText(/Survivor is paused/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Share to your story" })).toBeNull();
  });
});

describe("Community", () => {
  const rows = [
    { id: "p1", name: "Sammy", initial: "S", posted_at: "2026-12-04 03:00:00+00", body: "Mr Brightside", mission_title: "Your summer training song", high_fives: 2, mine: false, high_fived: true },
    { id: "p2", name: "Alex", initial: "A", posted_at: "2026-12-04 02:00:00+00", body: "Hello gym", mission_title: null, high_fives: 0, mine: true, high_fived: false },
  ];
  const now = Date.parse("2026-12-04T04:00:00Z");
  it("maps the feed with public names only", () => {
    const data = feedToCommunity(rows);
    expect(data.posts[0]).toMatchObject({ id: "p1", author: { name: "Sammy", initials: "S" }, text: "Mr Brightside", mission: "Your summer training song", highFived: true, mine: false });
    expect(data.posts[0]!.postedAt).toBe("2026-12-04T03:00:00.000Z");
  });
  it("lets a linked member post, high-five and delete their own post", () => {
    render(<CommunityFeed data={feedToCommunity(rows)} now={now} canPost />);
    expect(screen.getByRole("textbox", { name: "Share something with the gym" }).getAttribute("maxlength")).toBe("500");
    const fives = screen.getAllByRole("button", { name: /High-five|Remove your high-five/ });
    expect(fives[0]!.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("button", { name: "Delete your post" })).toHaveLength(1);
    expect(screen.getByText("Week mission · Your summer training song")).toBeTruthy();
  });
  it("tags the post box with this week's mission", () => {
    render(<CommunityFeed data={feedToCommunity([])} now={now} canPost mission={{ id: "m1", title: "A summer recipe" }} />);
    expect(screen.getByRole("textbox", { name: "Your post for this week’s mission" })).toBeTruthy();
    expect((document.querySelector("input[name=mission]") as HTMLInputElement).value).toBe("m1");
  });
  it("keeps posting off for members who aren't linked", () => {
    render(<CommunityFeed now={now} />);
    expect(screen.queryByRole("textbox")).toBeNull();
  });
});

describe("action notice", () => {
  it("shows known outcomes only", () => {
    render(<ActionNotice outcome="done" />);
    expect(screen.getByRole("status").textContent).toBe("Mission done: +40 points");
    cleanup();
    render(<ActionNotice outcome="toString" />);
    expect(screen.queryByRole("status")).toBeNull();
  });
});
