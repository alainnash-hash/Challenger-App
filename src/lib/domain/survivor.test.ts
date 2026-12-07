import { describe, expect, it } from "vitest";
import { survivorProgress, type SurvivorRows } from "./survivor";

// Rules v1 (Nash, 4 Dec): 7 Dec 2026 to 25 Jan 2027, 12 sessions, one a day.
const missions = [1, 2, 3, 4, 5, 6, 7].map((week) => ({
  id: `m${week}`, week, title: `Mission ${week}`, body: `Do mission ${week}`,
  place: (week <= 2 || week === 7 ? "app" : "gym") as "app" | "gym",
  alt_title: week === 4 ? "Do a 10-minute mobility routine" : null,
  alt_body: week === 4 ? "Do a 10-minute mobility routine in the gym this week." : null,
  unlocks_on: ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04", "2027-01-11", "2027-01-18"][week - 1]!,
}));
const base: SurvivorRows = {
  season: { id: "s1", name: "Summer Survivor", label: "Summer season", opens_on: null, starts_on: "2026-12-07", ends_on: "2027-01-25", target_sessions: 12, reward_text: null, away_per_week: 3, holiday_weeks_max: 2, mission_points: 40, share_points: 10 },
  missions, joined: true, days: [], away: [], completions: [], holidayWeeks: [], shareWeeks: [], recoveryAccess: true, current: true,
};

describe("Summer Survivor progress", () => {
  it("counts one session a day across visits, away workouts and gym missions", () => {
    const rows = { ...base, days: [{ local_date: "2026-12-08", kinds: ["gym"] }], completions: [{ mission_id: "m3", completed_on: "2026-12-08" }], away: [{ local_date: "2026-12-09" }] };
    expect(survivorProgress(rows, "2026-12-10").sessions).toBe(2);
  });
  it("marks a coach (staff or not competing, Nash 8 Dec) and nobody else", () => {
    expect(survivorProgress({ ...base, coach: true }, "2026-12-10")?.coach).toBe(true);
    expect(survivorProgress(base, "2026-12-10")).not.toHaveProperty("coach");
  });
  it("counts physio and coaching days in the member's own count", () => {
    expect(survivorProgress({ ...base, days: [{ local_date: "2026-12-08", kinds: ["physio"] }] }, "2026-12-10").sessions).toBe(1);
  });
  it("ignores days outside the season and revoked days", () => {
    const rows = { ...base, days: [{ local_date: "2026-12-06", kinds: ["gym"] }, { local_date: "2026-12-08", kinds: [] }, { local_date: "2027-01-26", kinds: ["gym"] }] };
    expect(survivorProgress(rows, "2027-01-26").sessions).toBe(0);
  });
  it("counts the final day, Monday 25 Jan, in week 7", () => {
    const progress = survivorProgress({ ...base, days: [{ local_date: "2027-01-25", kinds: ["gym"] }] }, "2027-01-25");
    expect(progress).toMatchObject({ sessions: 1, week: 7, weeks: 7, running: true });
    expect(progress.mission?.id).toBe("m7");
  });
  it("app missions count no session", () => {
    const progress = survivorProgress({ ...base, completions: [{ mission_id: "m1", completed_on: "2026-12-10" }] }, "2026-12-10");
    expect(progress.sessions).toBe(0);
    expect(progress.mission).toMatchObject({ id: "m1", place: "app", done: true, points: 40 });
  });
  it("week number and this week's mission, before and during the season", () => {
    expect(survivorProgress(base, "2026-12-15")).toMatchObject({ week: 2, running: true, mission: { id: "m2", done: false } });
    expect(survivorProgress(base, "2026-12-05")).toMatchObject({ week: 1, running: false, startsOn: "2026-12-07", mission: { id: "m1" } });
  });
  it("week 4 shows the mobility alternative without recovery", () => {
    const mission = survivorProgress({ ...base, recoveryAccess: false }, "2026-12-28").mission;
    expect(mission).toMatchObject({ title: "Do a 10-minute mobility routine", body: "Do a 10-minute mobility routine in the gym this week." });
    expect(survivorProgress(base, "2026-12-28").mission?.title).toBe("Mission 4");
  });
  it("holiday and share state for this week", () => {
    const rows = { ...base, holidayWeeks: ["2026-12-14"], away: [{ local_date: "2026-12-14" }, { local_date: "2026-12-15" }], shareWeeks: ["2026-12-14"] };
    expect(survivorProgress(rows, "2026-12-15")).toMatchObject({
      holiday: { on: true, weeksUsed: 1, weeksMax: 2, awayThisWeek: 2, awayMax: 3, loggedToday: true },
      share: { points: 10, claimed: true },
    });
    expect(survivorProgress(rows, "2026-12-22")).toMatchObject({ holiday: { on: false, awayThisWeek: 0, loggedToday: false }, share: { claimed: false } });
  });
  it("the final day shares week 7 for holiday, away and share", () => {
    const rows = { ...base, holidayWeeks: ["2027-01-18"], away: [{ local_date: "2027-01-24" }, { local_date: "2027-01-25" }], shareWeeks: ["2027-01-18"] };
    expect(survivorProgress(rows, "2027-01-25")).toMatchObject({ holiday: { on: true, awayThisWeek: 2, loggedToday: true }, share: { claimed: true } });
  });
  it("pre-season: week 0 from opens_on, with week 1's mission and its own short week", () => {
    const pre = { ...base, season: { ...base.season, opens_on: "2026-12-04" }, days: [{ local_date: "2026-12-04", kinds: ["gym"] }, { local_date: "2026-12-03", kinds: ["gym"] }],
      holidayWeeks: ["2026-12-04"], away: [{ local_date: "2026-12-05" }, { local_date: "2026-12-07" }], shareWeeks: ["2026-12-04"] };
    const progress = survivorProgress(pre, "2026-12-05");
    expect(progress).toMatchObject({ week: 0, running: true, sessions: 2, startsOn: "2026-12-04", mission: { id: "m1" },
      holiday: { on: true, awayThisWeek: 1, loggedToday: true }, share: { claimed: true } });
    // Week 1 starts fresh on Monday: its own holiday and share.
    expect(survivorProgress(pre, "2026-12-07")).toMatchObject({ week: 1, mission: { id: "m1" }, holiday: { on: false, awayThisWeek: 1 }, share: { claimed: false } });
    // Before the pre-season opens, nothing is running yet.
    expect(survivorProgress(pre, "2026-12-03")).toMatchObject({ running: false, week: 1 });
  });
  it("uses a mission's own points when it has them", () => {
    const rows = { ...base, missions: base.missions.map((mission) => (mission.week === 2 ? { ...mission, points: 75 } : mission)) };
    expect(survivorProgress(rows, "2026-12-15").mission?.points).toBe(75);
    expect(survivorProgress(rows, "2026-12-08").mission?.points).toBe(40);
  });
  it("pre-season days show while it runs, then don't count from week 1", () => {
    const pre = { ...base, season: { ...base.season, opens_on: "2026-12-04" }, days: [{ local_date: "2026-12-04", kinds: ["gym"] }, { local_date: "2026-12-08", kinds: ["gym"] }] };
    expect(survivorProgress(pre, "2026-12-05").sessions).toBe(1);
    expect(survivorProgress(pre, "2026-12-09").sessions).toBe(1);
  });
  it("after the end: week stays 7 and nothing is running", () => {
    expect(survivorProgress(base, "2027-02-02")).toMatchObject({ week: 7, running: false, mission: null });
  });
  it("shows the reward as coming soon until it's decided, and says if not joined", () => {
    expect(survivorProgress({ ...base, joined: false }, "2026-12-10")).toMatchObject({ reward: null, joined: false, target: 12 });
    expect(survivorProgress({ ...base, season: { ...base.season, reward_text: "Survivor tee" } }, "2026-12-10").reward).toBe("Survivor tee");
  });
  it("a lapsed membership is offered nothing (Jimmy's call for launch)", () => {
    expect(survivorProgress({ ...base, current: false }, "2026-12-10")).toMatchObject({ lapsed: true, mission: null });
  });
  describe("Evan's season (7 Dec to Sun 17 Jan, 20 sessions and 600 points)", () => {
    const evanMissions = [
      { week: 1, proof: "time" }, { week: 2, proof: "scan" }, { week: 3, proof: "honour" },
      { week: 4, proof: "honour" }, { week: 5, proof: "staff" }, { week: 6, proof: "goals" },
    ].map(({ week, proof }) => ({ ...missions[week - 1]!, place: "challenge" as const, proof, alt_title: null, alt_body: null, points: 50 }));
    const evan: SurvivorRows = { ...base, season: { ...base.season, ends_on: "2027-01-17", target_sessions: 20, target_points: 600 }, missions: evanMissions, points: 340 };
    it("is 6 weeks; Sunday 17 Jan is in week 6", () => {
      expect(survivorProgress(evan, "2027-01-17")).toMatchObject({ week: 6, weeks: 6, running: true });
      expect(survivorProgress(evan, "2027-01-18")).toMatchObject({ running: false, mission: null });
    });
    it("carries the points target and the member's own points", () => {
      expect(survivorProgress(evan, "2026-12-10")).toMatchObject({ target: 20, targetPoints: 600, points: 340 });
      expect(survivorProgress({ ...evan, points: undefined }, "2026-12-10").points).toBeNull();
      expect(survivorProgress(base, "2026-12-10")).toMatchObject({ targetPoints: 0, points: null });
    });
    it("this week's challenge with its proof; week 1's time once entered", () => {
      expect(survivorProgress(evan, "2026-12-08").mission).toMatchObject({ place: "challenge", proof: "time", points: 50, done: false });
      const timed = { ...evan, completions: [{ mission_id: "m1", completed_on: "2026-12-08", result_seconds: 245 }] };
      expect(survivorProgress(timed, "2026-12-09").mission).toMatchObject({ done: true, resultSeconds: 245 });
      expect(survivorProgress(evan, "2027-01-05").mission).toMatchObject({ proof: "staff" });
    });
    it("a challenge is not a session (a scan challenge's day already is one)", () => {
      const rows = { ...evan, completions: [{ mission_id: "m2", completed_on: "2026-12-15" }] };
      expect(survivorProgress(rows, "2026-12-16").sessions).toBe(0);
    });
    it("lists every week's challenge with its dates and status (Nash, 7 Dec: list them, clickable)", () => {
      const rows = { ...evan, completions: [{ mission_id: "m1", completed_on: "2026-12-08", result_seconds: 245 }] };
      const list = survivorProgress(rows, "2026-12-22").challenges;
      expect(list.map((item) => [item.week, item.status])).toEqual([[1, "done"], [2, "missed"], [3, "this_week"], [4, "upcoming"], [5, "upcoming"], [6, "upcoming"]]);
      expect(list[0]).toMatchObject({ from: "2026-12-07", to: "2026-12-13", resultSeconds: 245, points: 50 });
      expect(list[3]).toMatchObject({ from: "2026-12-28", to: "2027-01-03" });
      // The last week ends with the season: Sunday 17 Jan.
      expect(list[5]).toMatchObject({ from: "2027-01-11", to: "2027-01-17", proof: "goals" });
      // After the season, nothing is "this week".
      expect(survivorProgress(evan, "2027-01-18").challenges.every((item) => item.status === "missed")).toBe(true);
      // Draft missions (app or gym) are not challenges.
      expect(survivorProgress(base, "2026-12-10").challenges).toEqual([]);
    });
    it("an unknown proof is left out rather than guessed", () => {
      const odd = { ...evan, missions: evan.missions.map((mission) => (mission.week === 1 ? { ...mission, proof: "photo" } : mission)) };
      expect(survivorProgress(odd, "2026-12-08").mission).not.toHaveProperty("proof");
    });
  });
});

describe("the singlet order cut-off", () => {
  const withCutoff = { ...base, season: { ...base.season, singlet_order_cutoff: "2027-01-10" } };
  it("is open up to and including the cut-off day, then locked", () => {
    expect(survivorProgress(withCutoff, "2026-12-10")).toMatchObject({ singletOrderBy: "2027-01-10", singletLocked: false });
    expect(survivorProgress(withCutoff, "2027-01-10")).toMatchObject({ singletOrderBy: "2027-01-10", singletLocked: false });
    expect(survivorProgress(withCutoff, "2027-01-11")).toMatchObject({ singletOrderBy: "2027-01-10", singletLocked: true });
  });
  it("is open in the pre-season too", () => {
    expect(survivorProgress({ ...withCutoff, season: { ...withCutoff.season, opens_on: "2026-12-01" } }, "2026-12-03")).toMatchObject({ singletLocked: false });
  });
  it("says nothing when the season has no cut-off (or the column does not exist yet)", () => {
    const progress = survivorProgress(base, "2027-01-20");
    expect(progress.singletOrderBy).toBeUndefined();
    expect(progress.singletLocked).toBeUndefined();
    expect(survivorProgress({ ...base, season: { ...base.season, singlet_order_cutoff: null } }, "2027-01-20").singletLocked).toBeUndefined();
  });
});
