import { describe, expect, it } from "vitest";
import { tvScenes, tvSnapshotSchema, type TvSnapshot } from "./view";

const base: TvSnapshot = {
  today: "2026-12-10",
  goal: { month: "2026-12-01", target: 2500, current: 1486 },
  checkins_today: 62,
  season: { name: "Summer Survivor", ends_on: "2027-01-17", target_sessions: 20, target_points: 600 },
  week: [{ place: 1, name: "Sam", sessions: 3, points: 420, photo: null }],
  standings: [{ place: 1, name: "Mia", sessions: 14, points: 1240, photo: "7d3b1a8e-1111-4c2a-9a55-1234567890ab" }],
  all_time: [{ place: 1, name: "Josh", visits: 612, photo: null }],
  wins: [{ name: "Mia", badge: "early-bird", more: 0, photo: null }],
  birthdays: [{ first: "Ruby", lastInitial: "S" }, { first: "Cher", lastInitial: "" }],
  challenge: { week: 2, title: "Christmas Countdown 25", body: "12 exercises", points: 50, ends_on: "2026-12-13" },
  announcements: [{ id: "a1", title: "Christmas party", body: "RSVP so we know you're coming.", date_line: "Sat 12 Dec", image: "/tv/christmas-rsvp-qr.png", image_label: "RSVP here" }],
};
const names = (s: TvSnapshot) => tvScenes(s).map((scene) => scene.name);

describe("the TV's scenes", () => {
  it("plays every scene with data, in the design's order", () => {
    expect(names(base)).toEqual(["Gym goal", "This week", "Season", "All time", "Milestones", "Birthdays", "Announcement", "Challenge"]);
  });
  it("skips a scene with no data: no birthdays today means no birthday scene", () => {
    expect(names({ ...base, goal: null, season: null, week: [], standings: [], all_time: [], wins: [], birthdays: [], challenge: null, announcements: [] }))
      .toEqual(["Join"]);
    expect(names({ ...base, birthdays: [] })).not.toContain("Birthdays");
  });
  it("says the goal in plain numbers: progress, days to go, today's check-ins and what each day needs", () => {
    const goal = tvScenes(base)[0]!;
    expect(goal).toEqual({ kind: "goal", name: "Gym goal", title: "December gym goal", current: 1486, target: 2500, percent: 59,
      line: "59% there with 22 days to go. Every check-in counts.",
      stats: [{ value: 62, label: "check-ins today" }, { value: 47, label: "needed per day to hit the goal" }] });
  });
  it("leaves out today's check-ins until the sync sends them, and the per-day need once the goal is met", () => {
    const goal = tvScenes({ ...base, checkins_today: null, goal: { month: "2026-12-01", target: 100, current: 120 } })[0]!;
    expect(goal).toMatchObject({ percent: 100, line: "Goal reached. Every check-in still counts.", stats: [] });
  });
  it("names birthdays first name and last initial only", () => {
    const scene = tvScenes(base).find((s) => s.name === "Birthdays")!;
    expect(scene.kind === "cards" && scene.cards.map((c) => c.name)).toEqual(["Ruby S.", "Cher"]);
  });
  it("splits a busy birthday day over several scenes, six at a time", () => {
    const birthdays = Array.from({ length: 8 }, (_, i) => ({ first: `P${i}`, lastInitial: "A" }));
    expect(names({ ...base, birthdays }).filter((n) => n === "Birthdays")).toHaveLength(2);
  });
  it("shows the season race with its prize rule and each person's sessions", () => {
    const scene = tvScenes(base).find((s) => s.name === "Season")!;
    expect(scene).toMatchObject({ kind: "board", title: "Race to the singlet", sub: "20 sessions + 600 points wins the Summer Survivor singlet" });
    expect(scene.kind === "board" && scene.rows[0]).toEqual({ place: 1, name: "Mia", value: 1240, unit: "pts", extra: "14 sess.", photo: "7d3b1a8e-1111-4c2a-9a55-1234567890ab" });
  });
  it("shows the week's challenge with Evan's rules, its points and the days left", () => {
    expect(tvScenes(base).find((s) => s.name === "Challenge")).toEqual({ kind: "challenge", name: "Challenge",
      kicker: "Week 2 challenge · 50 points", title: "Christmas Countdown 25",
      line: "Complete it once this week: 12 Christmas exercises, 25 of each (reps, metres or calories, as listed), for time. 35-minute cap. Coaches will scale any exercise, including chin-ups and Nordics.",
      days: "4 days left", qrTitle: "Join Summer Survivor" });
    expect(tvScenes({ ...base, today: "2026-12-13" }).find((s) => s.name === "Challenge")).toMatchObject({ days: "Last day" });
  });
  it("keeps the week and season boards while a season runs, even with nobody on them yet (empty places are skeletons)", () => {
    expect(names({ ...base, week: [], standings: [] })).toEqual(["Gym goal", "This week", "Season", "All time", "Milestones", "Birthdays", "Announcement", "Challenge"]);
    expect(names({ ...base, season: null, week: [], standings: [] })).not.toContain("This week");
  });
  it("names a person's badge win by the badge's own name, with how many more they earned this week", () => {
    const cards = (wins: TvSnapshot["wins"]) => { const scene = tvScenes({ ...base, wins }).find((s) => s.name === "Milestones")!; return scene.kind === "cards" ? scene.cards : []; };
    expect(cards(base.wins)[0]).toEqual({ icon: "sun", name: "Mia", line: "Early bird", photo: null });
    expect(cards([{ name: "Tim", badge: "streak-12", more: 4, photo: null }])[0]).toEqual({ icon: "visits", name: "Tim", line: "12-week streak · +4 more", photo: null });
  });
  it("reads a snapshot from before the per-person wins (no 'more') as none more", () => {
    const parsed = tvSnapshotSchema.parse({ ...base, wins: [{ name: "Mia", badge: "core-mission", photo: null }] });
    expect(tvScenes(parsed).find((s) => s.name === "Milestones")).toMatchObject({ cards: [{ line: "Core mission regular" }] });
  });
});

describe("reading the snapshot", () => {
  it("accepts the database's answer and refuses a photo that isn't an id", () => {
    expect(tvSnapshotSchema.safeParse(base).success).toBe(true);
    expect(tvSnapshotSchema.safeParse({ ...base, week: [{ ...base.week[0], photo: "../../etc" }] }).success).toBe(false);
  });
});
