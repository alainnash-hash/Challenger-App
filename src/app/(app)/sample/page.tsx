import { notFound } from "next/navigation";
import { connection } from "next/server";
import { requestTime } from "@/lib/request-time";
import { ActionNotice } from "@/components/action-notice";
import { CommunityBoard } from "@/components/community-board";
import { CommunityFeed } from "@/components/community-feed";
import { RecoveryMissedNotice } from "@/components/recovery-missed-notice";
import { CommunityTabs } from "@/components/community-tabs";
import type { Board } from "@/lib/member/leaderboard.server";
import { HomeDashboard } from "@/components/home-dashboard";
import { MissionsDashboard } from "@/components/missions-dashboard";
import { BenchmarksSection } from "@/components/benchmarks/benchmarks-section";
import { BadgesStrip } from "@/components/badges/badges-strip";
import { YouProfile } from "@/components/you/you-profile";
import { profileFromRows } from "@/lib/domain/profile";
import { RewardsDashboard } from "@/components/rewards-dashboard";
import { PrizesView } from "@/components/prizes-view";
import { homeDashboardSchema } from "@/lib/domain/home";
import { BringAFriendCard, type BringAFriend } from "@/components/bring-a-friend";
import { BringAFriendFixNotice } from "@/components/bring-a-friend-fix-notice";
import { inviteQrSvg } from "@/lib/referrals/qr";

// Design review only: the approved mockups' sample numbers, so the filled
// states and their motion can be seen before real member data exists.
// Never served in production; nothing here comes from or goes to the database.
const sample = {
  displayName: "Nash",
  weeklyStreak: 6,
  // In a season, the season total, labelled as such (Nash, 23 Dec).
  points: 685,
  pointsScope: "season" as const,
  history: ["completed", "missed", "completed", "completed", "completed", "completed", "completed", "protected"],
  // Streak savers: one banked, and one used for last week (the kind notice shows).
  savers: 1,
  savedLastWeek: true,
  core: { completed: 2, target: 3, days: [true, false, true, false, false, false, false] },
  entitlements: { recovery_access: true, included_coaching_per_week: 1 },
  // Coaching done this week; recovery and the monthly check-up still open.
  bonusMissions: [{ kind: "recovery", points: 15, doneOn: "2026-12-21", daysThisWeek: 2 }, { kind: "coaching", points: 100, doneOn: "2026-12-01" }, { kind: "checkup", points: 50, lastOn: "2026-10-14" }],
  season: { label: "Summer season", name: "Summer Survivor", week: 3, weeks: 7, sessions: 9, target: 21, reward: "Survivor singlet" },
  recap: { weekStart: "2026-11-23", days: [true, false, true, true, false, true, false], visits: 4, target: 3, streak: 4, points: 85, missionsDone: 1, highlight: { kind: "personal_best" } },
};

const sampleRewards = {
  points: 685,
  pointsScope: "season" as const,
  weeklyStreak: 6,
  milestones: [
    // Earned, waiting at reception.
    { weeks: 4, reward: "Reward", claimed: false, earned: true },
    { weeks: 8, reward: "Reward", claimed: false },
    { weeks: 12, reward: "Reward", claimed: false },
  ],
  // Nothing waits at reception on the Rewards tab for now (Nash, 7 Dec).
  ready: [],
  shop: [
    { id: "shake", name: "Protein shake", cost: 150, look: "photo", image: "/sample/shake.jpg", alt: "Iced protein shake in a glass" },
    { id: "pass", name: "Guest pass", cost: 300, look: "pass" },
    { id: "merch", name: "Gym merch", cost: 500, look: "photo", image: "/sample/tee.jpg", alt: "Gym tee on a hanger" },
    { id: "pt", name: "Free PT session", cost: 1500, look: "pt" },
  ],
};

// ?faces=1: a few sample people with a profile photo (Nash, 7 Dec). A drawn face, never a real person's photo (Jimmy,
// 7 Dec: no member faces in the repo).
const FACE = "/sample/face.svg";
const face = (on: boolean) => (on ? { avatar: FACE } : {});

// The mockup's community examples, timed relative to now.
function sampleCommunity(now: number, faces = false) {
  const ago = (hours: number) => new Date(now - hours * 3_600_000).toISOString();
  return {
    goal: { month: "December", current: 812, target: 1000, yours: 9, reward: "a free recovery session", minVisits: 4 },
    posts: [
      // A coach's post shows the Coach label (Nash, 8 Dec: "just add coach").
      { id: "p0", author: { name: "Coach Dan", initials: "DN", colour: "blue", coach: true }, postedAt: ago(1), kind: "post",
        text: "Big week, team. Remember to book your recovery session after the heavy days.", highFives: 9 },
      { id: "p1", author: { name: "Jess A.", initials: "JA", colour: "lime", badge: "streak-8", ...face(faces) }, postedAt: ago(2), kind: "milestone",
        text: "hit an 8-week streak", detail: "unlocked a free PT session", highFives: 14 },
      { id: "p2", author: { name: "Dana K.", initials: "DK", colour: "orange", badge: "first-post" }, postedAt: ago(5), kind: "question",
        text: "Anyone keen for a Saturday 7am run before the 8am class? Looking for a buddy to keep me honest.", highFives: 6, replies: [
          { id: "r1", name: "Rico T.", initials: "RT", colour: "orange", badge: "early-bird", ...face(faces), postedAt: ago(4), text: "I am in. Meet at the front desk at 6:55?" },
          { id: "r2", name: "Coach Dan", initials: "DN", colour: "blue", coach: true, postedAt: ago(3), text: "Love this. I can join the first one and set an easy pace." },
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

// ?evan=1..6: Evan's season in that week, with its challenge (the wording from
// migration 20261206020000); ?evan=1&done=1 shows week 1 with a time entered.
const evanChallenges = [
  { title: "Summer Benchmark", body: "Row 1,000 m for time. Scale it to 750 m, or 1,000 m with rests. Enter your time here; you’ll try to beat it in week 6.", proof: "time" },
  { title: "Christmas Countdown 25", body: "12 exercises, 25 of each, 35-minute cap. Do it in the gym: your door scan that day counts.", proof: "scan" },
  { title: "Festive Fuel", body: "Log a meal photo or your protein on 4 of the 7 days this week. Once you’ve done 4 days, tick it here.", proof: "honour" },
  { title: "The Summer K", body: "10,000 steps on at least 5 of the 7 days.", proof: "honour" },
  { title: "Bring the Fam", body: "Bring a friend or family member to train with you. The front desk logs your guest. +150 more if they join by Sun 17 Jan.", proof: "staff" },
  { title: "2027 Game Plan", body: "Set 3 goals for the next 8 weeks and book a check-in with a coach by Sun 17 Jan. The check-in itself can be later.", proof: "goals" },
] as const;
function sampleEvan(week: number, done: boolean) {
  const challenge = evanChallenges[week - 1]!;
  return {
    ...sample.season, week, weeks: 6, sessions: 3 * week, target: 20, points: 95 * week, targetPoints: 600,
    joined: true, running: true, startsOn: "2026-12-07", weekOneOn: "2026-12-07", endsOn: "2027-01-17", lapsed: false,
    mission: { id: "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21", title: challenge.title, body: challenge.body, place: "challenge" as const, proof: challenge.proof, points: 50, done,
      ...(done && challenge.proof === "time" ? { resultSeconds: 245 } : {}) },
    share: { points: 10, claimed: false },
    holiday: { on: false, weeksUsed: 0, weeksMax: 2, awayThisWeek: 0, awayMax: 3, loggedToday: false, from: "2026-12-07", to: "2026-12-13" },
    // Every week: earlier ones done (week 2 missed, to show it), this one open, later ones locked.
    challenges: evanChallenges.map((item, index) => {
      const n = index + 1;
      const from = new Date(Date.UTC(2026, 11, 7 + 7 * index)).toISOString().slice(0, 10);
      const to = new Date(Date.UTC(2026, 11, 13 + 7 * index)).toISOString().slice(0, 10);
      const status = n === week ? (done ? "done" as const : "this_week" as const) : n > week ? "upcoming" as const : n === 2 ? "missed" as const : "done" as const;
      return { id: n === week ? "0b7a6c1e-3f2d-4e5a-9c8b-7d6e5f4a3b21" : `sample-challenge-${n}`, week: n, title: item.title, body: item.body, points: 50, proof: item.proof,
        from, to, status, ...(n === 1 && status === "done" ? { resultSeconds: 245 } : {}) };
    }),
  };
}

// The board with made-up names: ?board=shown puts "you" on it, otherwise you're hidden (14th).
// ?coach=1: the board as a coach sees it (Nash, 8 Dec: staff "use app, never compete"): no place of their own, told why.
// Coaches never rank, so no coach is on the sample board.
function sampleBoard(shown: boolean, faces = false, coach = false): Board {
  const names = ["Jess", "Rico", "Mia", "Dana", "Ben", "Priya", "Tom", "Lena", "Sam", "Ollie"];
  const weekRows = names.map((name, index) => ({ rank: index < 2 ? 1 : index + 1, name, initial: name[0]!, sessions: Math.max(6 - Math.floor(index / 2), 1), points: Math.max(6 - Math.floor(index / 2), 1) * 25, me: false, ...face(faces && index % 3 === 0) }));
  const me = { rank: shown ? 4 : 14, name: "Nash", initial: "N", sessions: shown ? 5 : 2, points: shown ? 120 : 45, me: true };
  if (coach) return { ...sampleBoard(false, faces), coach: true, weekRows, seasonRows: weekRows.map((row) => ({ ...row, sessions: row.sessions * 2, points: row.points * 2 })) };
  return {
    optedIn: shown,
    season: { startsOn: "2026-12-07", endsOn: "2027-01-17", prize: "Top 5 at the end win an AHP duffle bag with goodies. An extra prize for the highest total will be announced." },
    week: { start: "2026-12-14", end: "2026-12-20", preseason: false },
    weekRows: shown ? [...weekRows.slice(0, 3), me, ...weekRows.slice(4)] : [...weekRows, me],
    seasonRows: [...weekRows.map((row) => ({ ...row, sessions: row.sessions * 2, points: row.points * 2 })), { ...me, rank: shown ? 6 : 17, sessions: shown ? 8 : 3, points: shown ? 210 : 80 }],
    winners: { weekStart: "2026-12-07", rows: [
      { rank: 1, name: "Jess", initial: "J", points: 100, me: false },
      { rank: 2, name: "Rico", initial: "R", points: 60, me: false },
      { rank: 3, name: "Nash", initial: "N", points: 30, me: true },
    ] },
  };
}

// The default workout for everyone (migration 20261208020000), as seeded.
const sampleWorkouts = [{ id: "sample-default-workout", title: "Full-body conditioning", coach: "AHP coaches", note: null, dueOn: "2027-01-17", points: 50, done: false,
  exercises: [{ name: "Row", detail: "500 m" }, { name: "Kettlebell swings", detail: "20" }, { name: "Push-ups", detail: "15" }, { name: "Goblet squats", detail: "10" },
    { name: "Run", detail: "200 m" }, { name: "Repeat", detail: "3 rounds, rest 90 s between" }] }];
// What the Prizes page reads from the season and settings (live values on 7 Dec).
const sampleFacts = { prizeText: "Top 5 at the end win an AHP duffle bag with goodies. An extra prize for the highest total will be announced.", weeklyBonus: [100, 60, 30], visitPoints: 10, recoveryPoints: 15 };

export default async function SamplePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if (process.env.VERCEL_ENV === "production") notFound();
  // Rendered per request, so "now" is the time of this visit.
  await connection();
  const now = requestTime();
  const params = await searchParams;
  const evan = Number(params.evan);
  const picked = Number.isInteger(evan) && evan >= 1 && evan <= 6 ? sampleEvan(evan, params.done === "1") : sampleSeason(params.holiday, now);
  // ?coach=1: Home, Rewards and the board as a coach sees them (Nash, 8 Dec: staff "use app, never compete").
  // ?join=1: a linked member who hasn't joined yet, so Home asks with the join popup (Nash, 10 Dec).
  const season = params.coach === "1" && picked ? { ...picked, coach: true } : params.join === "1" && picked ? { ...picked, joined: false } : picked;
  // ?prizes=1: the page the Summer Survivor card opens (use with ?evan= for Evan's season).
  // The Rewards tab's season part: ?board=shown puts "you" 6th, ?board=top 3rd, otherwise you're hidden from the board.
  const place = params.board === "shown" ? { optedIn: true, rank: 6 } : params.board === "top" ? { optedIn: true, rank: 3 } : { optedIn: false, rank: null };
  const rewardsSeason = homeDashboardSchema.parse({ ...sample, season }).season;
  const rewardsTab = <RewardsDashboard data={sampleRewards}>{rewardsSeason && <PrizesView season={rewardsSeason} facts={sampleFacts} place={place} />}</RewardsDashboard>;
  // ?prizes=1: the Rewards tab on its own (use with ?evan= for Evan's season).
  // ?benchmarks=1: Missions with the one line to the benchmarks, then every benchmark as on Account (the numbers come from /api/benchmarks).
  if (params.benchmarks === "1") return <><p className="sample-banner" role="note">Sample data for design review. Not real member data.</p>
    <MissionsDashboard data={{ core: sample.core, entitlements: sample.entitlements, bonusMissions: sample.bonusMissions, workouts: sampleWorkouts, season }} benchmarks />
    <hr className="sample-divider" /><div className="account-page"><BenchmarksSection /></div></>;
  // ?you=1: the You screen with the Badges card near the top (Nash, 7 Dec).
  if (params.you === "1") {
    const days = ["2026-11-23", "2026-11-25", "2026-11-27", "2026-11-30", "2026-12-02", "2026-12-04", "2026-12-07", "2026-12-08"].map((local_date) => ({ local_date, kinds: ["gym"] }));
    const profile = profileFromRows({ days, away: [], settings: { timezone: "Australia/Sydney", core_checkins_per_week: 3 }, holidayWeeks: [], now });
    const badges = [
      { id: "streak-4" as const, earned: true, earnedOn: "2026-12-06", seen: true, progress: null },
      { id: "first-post" as const, earned: true, earnedOn: "2026-12-03", seen: true, progress: null },
      { id: "streak-8" as const, earned: false, earnedOn: null, seen: true, progress: { current: 6, target: 8, remaining: 2, unit: "weeks" as const } },
      { id: "early-bird" as const, earned: false, earnedOn: null, seen: true, progress: null },
    ];
    return <><p className="sample-banner" role="note">Sample data for design review. Not real member data.</p>
      <YouProfile data={profile} name="Sam" badges={<BadgesStrip badges={badges} nextUpIds={["streak-8"]} />}
        profile={{ name: "Sam", nickname: params.faces === "1" ? "Sam" : null, avatar: params.faces === "1" ? FACE : null }} /></>;
  }
  if (params.prizes === "1") return <><p className="sample-banner" role="note">Sample data for design review. Not real member data.</p>{rewardsTab}</>;
  // ?friend=1: Bring a friend v2 switched on (Nash, 17 Dec): the Missions card, the earn line, the member's QR card and
  // the pinned Community post (Nash, 18 Dec).
  if (params.friend === "1") {
    const url = "https://assetchallengerapp.vercel.app/r/K7MP2QRT";
    const friend: BringAFriend = { kind: "ok", code: "K7MP2QRT", url, qrSvg: await inviteQrSvg(url), points: 200, invites: [
      { id: "sample-invite-1", firstName: "Alex", invitedOn: "2026-12-17", status: "invited", points: null },
      { id: "sample-invite-3", firstName: "Kim", invitedOn: "2026-12-08", status: "paid", points: 200 },
      { id: "sample-invite-4", firstName: "Lee", invitedOn: "2026-10-01", status: "closed", points: null },
    ] };
    return <><p className="sample-banner" role="note">Sample data for design review. Not real member data.</p>
      {/* &fixnote=1: the one-time note about the broken share link (Nash, 23 Dec), on a date it still shows. */}
      {params.fixnote === "1" && <BringAFriendFixNotice now={Date.parse("2026-12-24T00:00:00Z")} points={200} />}
      <MissionsDashboard data={{ core: sample.core, entitlements: sample.entitlements, bonusMissions: sample.bonusMissions, workouts: sampleWorkouts, season }} friendPoints={200} />
      <hr className="sample-divider" />
      <RewardsDashboard data={sampleRewards}>{rewardsSeason && <PrizesView season={rewardsSeason} facts={{ ...sampleFacts, referralJoinPoints: 200 }} place={place} />}
        <BringAFriendCard data={friend} /></RewardsDashboard>
      <hr className="sample-divider" />
      <CommunityFeed data={sampleCommunity(now, false)} now={now} bringAFriendPoints={200} /></>;
  }
  // A coach doesn't get the recovery room bonus card (homeFromRows leaves it out for staff; QA, 11 Dec).
  const bonusMissions = params.coach === "1" ? sample.bonusMissions.filter((mission) => mission.kind !== "recovery") : sample.bonusMissions;

  return (
    <>
      <p className="sample-banner" role="note">Sample data for design review. Not real member data.</p>
      <ActionNotice />
      {/* ?recnote=1: the one-time note about missed recovery room days (Nash, 23 Dec), on a date it still shows. */}
      {params.recnote === "1" && <RecoveryMissedNotice now={Date.parse("2026-12-24T00:00:00Z")} show />}
      {/* ?history=0: a new member with no finished weeks yet (the empty streak bars). */}
      <HomeDashboard data={{ ...sample, bonusMissions, season, ...(params.history === "0" ? { history: [], weeklyStreak: 0 } : {}) }} />
      <hr className="sample-divider" />
      <MissionsDashboard data={{ core: sample.core, entitlements: sample.entitlements, bonusMissions, workouts: sampleWorkouts, season }} />
      <hr className="sample-divider" />
      {rewardsTab}
      <hr className="sample-divider" />
      <CommunityTabs feed={<CommunityFeed data={sampleCommunity(now, params.faces === "1")} now={now} />} board={<CommunityBoard board={sampleBoard(params.board === "shown", params.faces === "1", params.coach === "1")} />}
        initial={params.tab === "board" ? "board" : "feed"} />
    </>
  );
}
