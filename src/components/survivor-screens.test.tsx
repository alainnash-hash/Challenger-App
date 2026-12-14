import type { HomeDashboardData } from "@/lib/domain/home";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
import { HomeDashboard } from "./home-dashboard";
import { SurvivorChallenges, SurvivorMissions } from "./survivor-missions";
import { CommunityFeed } from "./community-feed";
import { ActionNotice } from "./action-notice";
import { ActionForm, actionEvent } from "./action-form";
import { CoachWorkouts } from "./coach-workouts";
import { feedToCommunity } from "@/lib/member/community.server";

afterEach(cleanup);

// Missions shows the season block on top and the week-by-week list in its Challenges tab (Nash, 8 Dec); these tests
// read both together, as a member sees them across the page.
const MissionsPage = ({ retest, ...props }: Parameters<typeof SurvivorMissions>[0] & { retest?: boolean }) =>
  <><SurvivorMissions {...props} /><SurvivorChallenges season={props.season} retest={retest} /></>;

// Synthetic season data, as survivorProgress builds it.
const season = {
  challenges: [] as NonNullable<HomeDashboardData["season"]>["challenges"],
  label: "Summer season", name: "Summer Survivor", week: 2, weeks: 7, sessions: 3, target: 21, reward: null,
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
    expect(screen.getByText("3 of 21 sessions")).toBeTruthy();
    cleanup();
    render(<HomeDashboard data={{ weeklyStreak: 0, points: 0, core: null, season: { ...season, running: false, week: 1 } }} />);
    expect(screen.getByText(/Starts Mon,? 7 Dec/)).toBeTruthy();
  });
});

describe("Holiday mode on Home", () => {
  const home = (holiday: Partial<typeof season.holiday> & { from?: string; to?: string; running?: { workout: "run" | "swim"; startedAt: string } }) =>
    render(<HomeDashboard data={{ weeklyStreak: 0, points: 0, core: null, season: { ...season, holiday: { ...season.holiday, from: "2026-12-07", to: "2026-12-13", ...holiday } } }} />);
  afterEach(() => { delete document.documentElement.dataset.holiday; localStorage.clear(); });

  it("a switch to slide on, under the season card", () => {
    home({});
    const off = screen.getByRole("switch", { name: "Holiday mode, off. Turn on" });
    expect(off.getAttribute("aria-checked")).toBe("false");
    expect((off.closest("form")?.querySelector("input[name=on]") as HTMLInputElement).value).toBe("1");
    expect(document.documentElement.dataset.holiday).toBeUndefined();
  });
  it("a tap doesn't switch it (only a slide does); Enter or Space still does", async () => {
    const fetchMock = vi.fn(async () => Response.json({ outcome: "on" }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      home({});
      const off = screen.getByRole("switch", { name: "Holiday mode, off. Turn on" });
      // A finger or mouse click has a click count (detail 1).
      await act(async () => { fireEvent.click(off, { detail: 1 }); });
      expect(fetchMock).not.toHaveBeenCalled();
      // Keyboards and screen readers click with no count.
      await act(async () => { fireEvent.click(off, { detail: 0 }); });
      expect(fetchMock).toHaveBeenCalledWith("/api/survivor/holiday", expect.objectContaining({ method: "POST" }));
    } finally { vi.unstubAllGlobals(); }
  });
  it("on: the pass with stamps, the light look, and always a way back to the gym", () => {
    home({ on: true, weeksUsed: 1, awayThisWeek: 1 });
    expect(screen.getByRole("img", { name: "1 of 3 away workouts this week" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Start workout" }).closest("form")?.getAttribute("action")).toBe("/api/survivor/workout-start");
    // Scoped to the pass: the walkthrough can show the same date elsewhere on Home (QA, 8 Dec: flaky in full runs).
    expect(document.querySelector(".holiday-pass")?.textContent).toMatch(/Mon,? 7 Dec/);
    // Even with an away workout logged, it can be ended; the week stays used.
    expect(screen.getByRole("switch", { name: "Holiday mode, on. Turn off" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText(/This week stays one of your holiday weeks/)).toBeTruthy();
    expect(document.documentElement.dataset.holiday).toBe("on");
    expect(localStorage.getItem("ahp-holiday-until")).toBe("2026-12-13");
    cleanup();
    home({ on: true, awayThisWeek: 3 });
    expect(screen.queryByRole("button", { name: "Start workout" })).toBeNull();
    expect(screen.getByText("All 3 away workouts logged this week.")).toBeTruthy();
  });
  it("one away workout a week reads in the singular", () => {
    home({ awayMax: 1 });
    expect(screen.getByText(/log up to 1 away workout\./)).toBeTruthy();
    cleanup();
    home({ on: true, awayMax: 1, awayThisWeek: 0 });
    expect(screen.getByRole("img", { name: "0 of 1 away workout this week" })).toBeTruthy();
    cleanup();
    home({ on: true, awayMax: 1, awayThisWeek: 1 });
    expect(screen.getByText("Your away workout is logged this week.")).toBeTruthy();
  });
  it("a running workout shows the time from the server's start, and Finish waits for 20:00", () => {
    home({ on: true, running: { workout: "run", startedAt: new Date(Date.now() - 12 * 60_000).toISOString() } });
    expect(screen.queryByRole("button", { name: "Start workout" })).toBeNull();
    expect(screen.getByText(/^12:0\d$/)).toBeTruthy();
    expect(screen.getByText("It counts at 20:00, 8 min to go.")).toBeTruthy();
    const finish = screen.getByRole("button", { name: "Finish" }) as HTMLButtonElement;
    expect(finish.disabled).toBe(true);
    expect(finish.closest("form")?.getAttribute("action")).toBe("/api/survivor/workout-finish");
    expect(screen.getByRole("button", { name: "Cancel" }).closest("form")?.getAttribute("action")).toBe("/api/survivor/workout-cancel");
    cleanup();
    home({ on: true, running: { workout: "swim", startedAt: new Date(Date.now() - 21 * 60_000).toISOString() } });
    expect((screen.getByRole("button", { name: "Finish" }) as HTMLButtonElement).disabled).toBe(false);
    expect(screen.getByText("20 minutes done. Finish when you’re ready.")).toBeTruthy();
  });
  it("ended early this week with both weeks used: can still go back on", () => {
    home({ on: false, weeksUsed: 2, awayThisWeek: 1 });
    expect(screen.getByRole("switch", { name: "Holiday mode, off. Turn on" })).toBeTruthy();
    cleanup();
    home({ on: false, weeksUsed: 2, awayThisWeek: 0 });
    expect(screen.getByText("You’ve used your holiday weeks this season.")).toBeTruthy();
  });
  it("turning it off clears the light look", () => {
    localStorage.setItem("ahp-holiday-until", "2026-12-13");
    document.documentElement.dataset.holiday = "on";
    home({ on: false });
    expect(document.documentElement.dataset.holiday).toBeUndefined();
    expect(localStorage.getItem("ahp-holiday-until")).toBeNull();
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
    render(<MissionsPage season={season} />);
    expect(screen.getByRole("link", { name: "Post in Community" }).getAttribute("href")).toBe(`/community?mission=${season.mission.id}`);
    expect(screen.getByText("+40")).toBeTruthy();
  });
  it("marks a gym mission done with a form, and shows when it's done", () => {
    render(<MissionsPage season={{ ...season, mission: { ...season.mission, place: "gym" } }} />);
    const button = screen.getByRole("button", { name: "Mark as done" });
    expect(button.closest("form")?.getAttribute("action")).toBe("/api/survivor/gym-mission");
    cleanup();
    render(<MissionsPage season={{ ...season, mission: { ...season.mission, done: true } }} />);
    expect(screen.getByText("Done this week")).toBeTruthy();
  });
  it("holiday mode is on Home now; Missions only says what's paused", () => {
    render(<MissionsPage season={season} />);
    expect(screen.queryByRole("switch")).toBeNull();
    cleanup();
    const on = { ...season, mission: { ...season.mission, place: "gym" as const }, holiday: { ...season.holiday, on: true, from: "2026-12-07", to: "2026-12-13" } };
    render(<MissionsPage season={on} />);
    expect(screen.queryByRole("button", { name: "Mark as done" })).toBeNull();
    expect(screen.getByText("Paused while you’re on holiday.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to the gym on Home" }).getAttribute("href")).toBe("/");
  });
  it("pauses coach workouts on holiday", () => {
    const workouts = [{ id: season.mission.id, title: "Leg day", coach: "Coach Kim", note: null, dueOn: "2026-12-09", points: 30, done: false, exercises: [] }];
    render(<CoachWorkouts workouts={workouts} paused />);
    expect(screen.queryByRole("button", { name: "Mark as done" })).toBeNull();
    cleanup();
    render(<CoachWorkouts workouts={workouts} />);
    expect(screen.getByRole("button", { name: "Mark as done" }).closest("form")?.getAttribute("action")).toBe("/api/survivor/workout");
  });
  it("offers share with its points, and says when it's claimed", () => {
    render(<MissionsPage season={season} />);
    expect(screen.getByRole("button", { name: "Done, I tagged @assethp" })).toBeTruthy();
    cleanup();
    render(<MissionsPage season={{ ...season, share: { points: 10, claimed: true } }} />);
    expect(screen.getByText(/Done this week. Thanks/)).toBeTruthy();
  });
  describe("Evan's challenges", () => {
    const challenge = (proof: "time" | "scan" | "honour" | "staff" | "goals", extra = {}) =>
      ({ ...season, targetPoints: 600, points: 340, target: 20, reward: "singlet", mission: { ...season.mission, place: "challenge" as const, proof, points: 50, ...extra } });
    describe("the season list and full rules (Nash, 7 Dec: list them, clickable; the PDF's rules)", () => {
      const id = season.mission.id;
      const list = [
        { id: "c1", week: 1, title: "Summer Benchmark", body: "Row 1,000 m for time.", points: 50, proof: "time" as const, from: "2026-12-07", to: "2026-12-13", status: "done" as const, resultSeconds: 245 },
        { id, week: 2, title: "Christmas Countdown 25", body: "12 exercises, 25 of each.", points: 50, proof: "scan" as const, from: "2026-12-14", to: "2026-12-20", status: "this_week" as const },
        { id: "c4", week: 4, title: "The Summer K", body: "10,000 steps on at least 5 of the 7 days.", points: 50, proof: "honour" as const, from: "2026-12-28", to: "2027-01-03", status: "upcoming" as const },
        { id: "c6", week: 6, title: "2027 Game Plan", body: "Set 3 goals.", points: 50, proof: "goals" as const, from: "2027-01-11", to: "2027-01-17", status: "upcoming" as const },
      ];
      const withList = () => ({ ...challenge("scan", { title: "Christmas Countdown 25" }), challenges: list });
      it("every row but the secret ones, and the side quest, are buttons that open a sheet", () => {
        render(<MissionsPage season={{ ...withList(), week: 3 }} />);
        const rows = screen.getAllByRole("button", { name: /Open the rules$/ });
        expect(rows).toHaveLength(4); // week 6 is still a secret in week 3
        expect(screen.getByRole("button", { name: /^Week 4, 28 Dec – 3 Jan: The Summer K, 50 points, Opens Mon 28 Dec/ })).toBeTruthy();
        expect(screen.getByRole("button", { name: /Week 1, 7–13 Dec: Summer Benchmark, 50 points, Done/ })).toBeTruthy();
      });
      it("this week's sheet has the hype, the 12 exercises, proof, points, the computed deadline and the action", () => {
        render(<MissionsPage season={withList()} />);
        fireEvent.click(screen.getByRole("button", { name: /Christmas Countdown 25, 50 points, This week/ }));
        const sheet = screen.getByRole("dialog", { name: "Christmas Countdown 25" });
        expect(sheet.textContent).toContain("12 exercises. 25 of each. Count it down.");
        expect(sheet.textContent).toContain("The 12 exercises, 25 of each");
        expect(sheet.textContent).not.toContain("25 reps"); // three of the twelve are metres or calories
        expect(sheet.querySelectorAll(".challenge-exercises li")).toHaveLength(12);
        expect(sheet.textContent).toContain("Santa Sled Push: 25 m");
        expect(sheet.textContent).toContain("A gym scan the same day");
        expect(sheet.textContent).toContain("Sunday 20 December, 11:59pm");
        expect(within(sheet).getByRole("button", { name: "Mark as done" }).closest("form")?.getAttribute("action")).toBe("/api/survivor/challenge");
      });
      it("next week can be read but not done", () => {
        render(<MissionsPage season={{ ...withList(), week: 3 }} />);
        fireEvent.click(screen.getByRole("button", { name: /The Summer K/ }));
        const sheet = screen.getByRole("dialog", { name: "The Summer K" });
        expect(sheet.textContent).toContain("Hit 10,000 steps on at least 5 of the 7 days.");
        expect(sheet.textContent).toContain("Sunday 3 January, 11:59pm");
        expect((within(sheet).getByRole("button", { name: /^Opens Monday 28 December$/ }) as HTMLButtonElement).disabled).toBe(true);
        expect(within(sheet).queryByRole("button", { name: "Mark as done" })).toBeNull();
      });
      // Nash, 8 Dec: "like a game when its not yet the current week its a sceret like greyed out. but just show whats next".
      // Nash, 8 Dec: "if they click the secret challenge dont do anything. theres a date already": a plain row, not a button.
      it("weeks after next stay secret: no title, no rules, nothing to tap, just the date it opens", () => {
        render(<MissionsPage season={withList()} />);
        const list = document.querySelector(".challenge-list")!;
        const row = list.querySelector("[data-secret]")!;
        expect(row.tagName).not.toBe("BUTTON");
        expect(row.textContent).toContain("Secret challenge");
        expect(row.textContent).toContain("Opens Mon 28 Dec");
        expect(list.querySelectorAll("[data-secret]")).toHaveLength(2);
        expect(screen.queryByRole("button", { name: /Secret challenge|The Summer K|2027 Game Plan/ })).toBeNull();
        expect(list.textContent).not.toContain("The Summer K");
        expect(list.textContent).not.toContain("2027 Game Plan");
        fireEvent.click(row);
        expect(screen.queryByRole("dialog")).toBeNull();
        expect(screen.getByRole("button", { name: /Christmas Countdown 25, 50 points, This week/ }).hasAttribute("data-secret")).toBe(false);
      });
      // Benchmarks are live, so the side quest shows its real state (Jimmy, 7 Dec): opens in week 6 with its date,
      // then the retest in Benchmarks on the profile.
      const sideQuest = () => screen.getByRole("dialog", { name: "Beat Your Benchmark" });
      it("before week 6, the side quest says when it opens, with its rules and nothing to press yet", () => {
        render(<MissionsPage season={withList()} retest />);
        const row = screen.getByRole("button", { name: /^Side quest: Beat Your Benchmark, 50 points, Opens Mon 11 Jan. Open the rules$/ });
        expect(row.textContent).toContain("Opens Mon 11 Jan");
        fireEvent.click(row);
        expect(sideQuest().textContent).toContain("retest the 1,000 m row in week 6");
        expect(sideQuest().textContent).toContain("Sunday 17 January, 11:59pm");
        expect((within(sideQuest()).getByRole("button", { name: "Opens Monday 11 January" }) as HTMLButtonElement).disabled).toBe(true);
        expect(within(sideQuest()).queryAllByRole("link")).toHaveLength(0);
        expect(document.body.textContent).not.toContain("Coming with Benchmarks");
      });
      it("in week 6, the side quest is open and goes to the retest in Benchmarks on the profile", () => {
        render(<MissionsPage season={{ ...withList(), week: 6 }} retest />);
        fireEvent.click(screen.getByRole("button", { name: /^Side quest: Beat Your Benchmark, 50 points, This week. Open the rules$/ }));
        expect(within(sideQuest()).getByRole("link", { name: "Enter your retest time" }).getAttribute("href")).toBe("/account#bm-heading");
      });
      it("with Benchmarks off, week 6 links nowhere that isn't there", () => {
        render(<MissionsPage season={{ ...withList(), week: 6 }} />);
        fireEvent.click(screen.getByRole("button", { name: /^Side quest: Beat Your Benchmark, 50 points, This week/ }));
        expect(within(sideQuest()).queryAllByRole("link")).toHaveLength(0);
      });
      it("after week 6, the side quest has closed", () => {
        render(<MissionsPage season={{ ...withList(), week: 7 }} retest />);
        fireEvent.click(screen.getByRole("button", { name: /^Side quest: Beat Your Benchmark, 50 points, Closed. Open the rules$/ }));
        expect(sideQuest().textContent).toContain("This side quest has closed.");
        expect(within(sideQuest()).queryAllByRole("link")).toHaveLength(0);
      });
      it("this week's big card opens the same rules from Full rules", () => {
        render(<MissionsPage season={withList()} />);
        fireEvent.click(screen.getByRole("button", { name: "Full rules" }));
        expect(screen.getByRole("dialog", { name: "Christmas Countdown 25" }).textContent).toContain("Pec the Halls (pec deck)");
      });
    });
    it("week 1: enter your row time in minutes and seconds", () => {
      render(<MissionsPage season={challenge("time")} />);
      expect(screen.getByText(/WEEK 2 CHALLENGE · ENTER YOUR TIME/)).toBeTruthy();
      const button = screen.getByRole("button", { name: "Save my time" });
      expect(button.closest("form")?.getAttribute("action")).toBe("/api/survivor/challenge");
      expect(screen.getByLabelText("Minutes")).toBeTruthy();
      expect(screen.getByLabelText("Seconds")).toBeTruthy();
      cleanup();
      render(<MissionsPage season={challenge("time", { done: true, resultSeconds: 245 })} />);
      expect(screen.getByText("Your time: 4:05")).toBeTruthy();
    });
    it("scan and honour challenges are a tick; staff and goals are ticked by staff", () => {
      for (const proof of ["scan", "honour"] as const) {
        render(<MissionsPage season={challenge(proof)} />);
        expect(screen.getByRole("button", { name: "Mark as done" }).closest("form")?.getAttribute("action")).toBe("/api/survivor/challenge");
        cleanup();
      }
      render(<MissionsPage season={challenge("staff")} />);
      expect(screen.queryByRole("button", { name: "Mark as done" })).toBeNull();
      expect(screen.getByText("The front desk ticks this off when your guest trains with you.")).toBeTruthy();
      cleanup();
      // The Game Plan: the member writes three goals; the coach ticks the booking (see game-plan-goals.test.tsx).
      render(<MissionsPage season={challenge("goals")} />);
      expect(screen.getByText("Book a short coach check-in; your coach ticks it off.")).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Mark as done" })).toBeNull();
    });
    it("holiday mode pauses the row and the Countdown, not the home-or-away ones", () => {
      const away = (proof: "time" | "scan" | "honour") => ({ ...challenge(proof), holiday: { ...season.holiday, on: true, from: "2026-12-07", to: "2026-12-13" } });
      for (const proof of ["time", "scan"] as const) {
        render(<MissionsPage season={away(proof)} />);
        expect(screen.getByText("Paused while you’re on holiday.")).toBeTruthy();
        expect(screen.queryByRole("button", { name: /Save my time|Mark as done/ })).toBeNull();
        cleanup();
      }
      render(<MissionsPage season={away("honour")} />);
      expect(screen.getByRole("button", { name: "Mark as done" })).toBeTruthy();
    });
    it("shows sessions and points toward both targets, and #summersurvivor on the story mission", () => {
      render(<MissionsPage season={challenge("honour")} />);
      expect(screen.getByText(/3 of 20 sessions · 340 of 600 points/)).toBeTruthy();
      expect(screen.getByText(/#summersurvivor/)).toBeTruthy();
    });
    it("Home's card has a points bar next to the sessions bar", () => {
      render(<HomeDashboard data={{ weeklyStreak: 0, points: 0, core: null, season: challenge("honour") }} />);
      expect(screen.getByRole("progressbar", { name: /points/ }).getAttribute("aria-valuetext")).toBe("340 of 600 points");
      expect(screen.getByText("Hit both for your singlet")).toBeTruthy();
    });
  });
  it("asks to join first, and pauses everything for a lapsed membership", () => {
    render(<MissionsPage season={{ ...season, joined: false }} />);
    expect(screen.getByRole("button", { name: "Join Survivor" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Post in Community" })).toBeNull();
    cleanup();
    render(<MissionsPage season={{ ...season, lapsed: true, mission: null }} />);
    expect(screen.getByText(/Survivor is paused/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Done, I tagged @assethp" })).toBeNull();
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
    expect(screen.getByText("Mission done: +40 points").getAttribute("role")).toBe("status");
    cleanup();
    render(<ActionNotice outcome="toString" />);
    expect(screen.getByRole("status").textContent).toBe("");
  });
  it("shows a background action's outcome as a quick toast", async () => {
    vi.useFakeTimers();
    try {
      render(<ActionNotice />);
      act(() => { window.dispatchEvent(new CustomEvent(actionEvent, { detail: { outcome: "logged" } })); });
      expect(screen.getByRole("status").textContent).toBe("Away workout logged. It counts as a session.");
      act(() => { vi.advanceTimersByTime(2300); });
      expect(screen.getByRole("status").textContent).toBe("");
    } finally { vi.useRealTimers(); }
  });
  it("ActionForm posts in the background and announces the outcome", async () => {
    const fetchMock = vi.fn(async () => Response.json({ outcome: "workout_done" }));
    vi.stubGlobal("fetch", fetchMock);
    try {
      render(<><ActionNotice /><ActionForm action="/api/survivor/workout"><input type="hidden" name="workout" value="w1" /><button type="submit">Go</button></ActionForm></>);
      await act(async () => { screen.getByRole("button", { name: "Go" }).click(); });
      expect(fetchMock).toHaveBeenCalledWith("/api/survivor/workout", expect.objectContaining({ method: "POST", headers: { Accept: "application/json" } }));
      expect(screen.getByRole("status").textContent).toBe("Workout done. Nice work!");
    } finally { vi.unstubAllGlobals(); }
  });
});
