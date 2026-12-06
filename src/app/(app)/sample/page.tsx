import { notFound } from "next/navigation";
import { connection } from "next/server";
import { requestTime } from "@/lib/request-time";
import { ActionNotice } from "@/components/action-notice";
import { CommunityBoard } from "@/components/community-board";
import { CommunityFeed } from "@/components/community-feed";
import { CommunityTabs } from "@/components/community-tabs";
import type { Board } from "@/lib/member/leaderboard.server";
import { HomeDashboard } from "@/components/home-dashboard";
import { MissionsDashboard } from "@/components/missions-dashboard";
import { RewardsDashboard } from "@/components/rewards-dashboard";

// Design review only: the approved mockups' sample numbers, so the filled
// states and their motion can be seen before real member data exists.
// Never served in production; nothing here comes from or goes to the database.
const sample = {
  displayName: "Nash",
  weeklyStreak: 6,
  points: 1240,
  history: ["completed", "missed", "completed", "completed", "completed", "completed", "completed", "protected"],
  // Streak savers: one banked, and one used for last week (the kind notice shows).
  savers: 1,
  savedLastWeek: true,
  core: { completed: 2, target: 3, days: [true, false, true, false, false, false, false] },
  entitlements: { recovery_access: true, included_coaching_per_week: 1 },
  // Coaching done this week; recovery and the monthly check-up still open.
  bonusMissions: [{ kind: "recovery", points: 15 }, { kind: "coaching", points: 100, doneOn: "2026-12-01" }, { kind: "checkup", points: 50, lastOn: "2026-10-14" }],
  season: { label: "Summer season", name: "Summer Survivor", week: 3, weeks: 7, sessions: 9, target: 21, reward: "Survivor singlet" },
  recap: { weekStart: "2026-11-23", days: [true, false, true, true, false, true, false], visits: 4, target: 3, streak: 4, points: 85, missionsDone: 1, highlight: { kind: "personal_best" } },
};

const sampleRewards = {
  points: 1240,
  weeklyStreak: 6,
  milestones: [
    // Earned, waiting at reception.
    { weeks: 4, reward: "Smoothie", claimed: false, earned: true },
    { weeks: 8, reward: "Free PT session", claimed: false },
    { weeks: 12, reward: "Gym hoodie", claimed: false },
  ],
  ready: [{ reward: "Smoothie", why: "4-week streak" }, { reward: "a free recovery session", why: "November gym goal" }],
  shop: [
    { id: "shake", name: "Protein shake", cost: 150, look: "photo", image: "/sample/shake.jpg", alt: "Iced protein shake in a glass" },
    { id: "pass", name: "Guest pass", cost: 300, look: "pass" },
    { id: "merch", name: "Gym merch", cost: 500, look: "photo", image: "/sample/tee.jpg", alt: "Gym tee on a hanger" },
    { id: "pt", name: "Free PT session", cost: 1500, look: "pt" },
  ],
};

// The mockup's community examples, timed relative to now.
function sampleCommunity(now: number) {
  const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
  return {
    goal: { month: "December", current: 812, target: 1000, yours: 9, reward: "a free recovery session", minVisits: 4 },
    posts: [
      { id: "p1", author: { name: "Jess A.", initials: "JA", colour: "lime", badge: "streak-8" }, postedAt: ago(2), kind: "milestone",
        text: "hit an 8-week streak", detail: "unlocked a free PT session", highFives: 14,
        photo: { src: "/sample/member-photo.jpg", alt: "Jess on the leg press" } },
      { id: "p2", author: { name: "Dana K.", initials: "DK", colour: "orange", badge: "first-post" }, postedAt: ago(5), kind: "question",
        text: "Anyone keen for a Saturday 7am run before the 8am class? Looking for a buddy to keep me honest.", highFives: 6, replies: [
          { id: "r1", name: "Rico T.", initials: "RT", colour: "orange", badge: "early-bird", postedAt: ago(4), text: "I am in. Meet at the front desk at 6:55?" },
          { id: "r2", name: "Coach Dan", initials: "DN", colour: "blue", postedAt: ago(3), text: "Love this. I can join the first one and set an easy pace." },
          { id: "r3", name: "Mia P.", initials: "MP", colour: "lime", badge: "summer-survivor", postedAt: ago(1), text: "Count me in for next Saturday!" },
        ] },
    ],
  };
}

// ?holiday=off|on: a joined member mid-season, for reviewing holiday mode on Home.
// ?holiday=timer|timer-done: on holiday with a workout running 12 or 21 minutes.
function sampleSeason(holiday: string | string[] | undefined, now: number) {
  if (holiday !== "on" && holiday !== "off" && holiday !== "timer" && holiday !== "timer-done") return sample.season;
  const on = holiday !== "off";
  const minutes = holiday === "timer" ? 12 : holiday === "timer-done" ? 21 : null;
  return {
    ...sample.season, joined: true, running: true, startsOn: "2026-12-04", weekOneOn: "2026-12-07", lapsed: false,
    mission: { id: "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21", title: "Plank PB", body: "Hold a plank as long as you can at the gym.", place: "gym" as const, points: 40, done: false },
    share: { points: 10, claimed: false },
    holiday: { on, weeksUsed: on ? 1 : 0, weeksMax: 2, awayThisWeek: on ? 1 : 0, awayMax: 3, loggedToday: false, from: "2026-12-21", to: "2026-12-27",
      ...(minutes === null ? {} : { running: { workout: "run" as const, startedAt: new Date(now - minutes * 60_000).toISOString() } }) },
  };
}

// The board with made-up names: ?board=shown puts "you" on it, otherwise you're hidden (14th).
function sampleBoard(shown: boolean): Board {
  const names = ["Jess", "Rico", "Mia", "Dana", "Coach Dan", "Priya", "Tom", "Lena", "Sam", "Ollie"];
  const weekRows = names.map((name, index) => ({ rank: index < 2 ? 1 : index + 1, name, initial: name[0]!, sessions: Math.max(6 - Math.floor(index / 2), 1), me: false }));
  const me = { rank: shown ? 4 : 14, name: "Nash", initial: "N", sessions: shown ? 5 : 2, me: true };
  return {
    optedIn: shown,
    season: { startsOn: "2026-12-07", endsOn: "2027-01-25" },
    week: { start: "2026-12-14", end: "2026-12-20", preseason: false },
    weekRows: shown ? [...weekRows.slice(0, 3), me, ...weekRows.slice(4)] : [...weekRows, me],
    seasonRows: [...weekRows.map((row) => ({ ...row, sessions: row.sessions * 2 })), { ...me, rank: shown ? 6 : 17, sessions: shown ? 8 : 3 }],
    winners: { weekStart: "2026-12-07", rows: [
      { rank: 1, name: "Jess", initial: "J", points: 100, me: false },
      { rank: 2, name: "Rico", initial: "R", points: 60, me: false },
      { rank: 3, name: "Nash", initial: "N", points: 30, me: true },
    ] },
  };
}

export default async function SamplePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.VERCEL_ENV === "production") notFound();
  // Rendered per request, so "now" is the time of this visit.
  await connection();
  const now = requestTime();
  const params = await searchParams;
  const season = sampleSeason(params.holiday, now);

  return (
    <>
      <p className="sample-banner" role="note">Sample data for design review. Not real member data.</p>
      <ActionNotice />
      <HomeDashboard data={{ ...sample, season }} />
      <hr className="sample-divider" />
      <MissionsDashboard data={{ core: sample.core, entitlements: sample.entitlements, bonusMissions: sample.bonusMissions, season }} />
      <hr className="sample-divider" />
      <RewardsDashboard data={sampleRewards} />
      <hr className="sample-divider" />
      <CommunityTabs feed={<CommunityFeed data={sampleCommunity(now)} now={now} />} board={<CommunityBoard board={sampleBoard(params.board === "shown")} />}
        initial={params.tab === "board" ? "board" : "feed"} />
    </>
  );
}
