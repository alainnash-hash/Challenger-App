// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb } from "../../../scripts/pglite-db.mjs";

// The gym wall TV (migration 20261210020000_gym_tv): what tv_snapshot shows, who it never shows, and the sync's two
// receivers. Against the real migrations in PGlite. Synthetic data only: example.test emails, ANON member numbers.

let db: PGlite;
const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rows<T>(sql, params))[0]!;
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

type Row = { place: number; name: string; points?: number; visits?: number; photo: string | null };
type Snapshot = {
  goal: { target: number; current: number } | null; checkins_today: number | null; week: Row[]; standings: Row[];
  all_time: Row[]; wins: { name: string; badge: string; more: number }[]; birthdays: { first: string; lastInitial: string }[];
  challenge: { week: number; title: string; points: number; ends_on: string } | null;
  announcements: { title: string; image: string | null }[];
};
let today: string;
const snapshot = async (day = today, now = "now()") =>
  (await one<{ s: Snapshot }>(`select public.tv_snapshot($1::date, ${now === "now()" ? "now()" : `'${now}'::timestamptz`}) as s`, [day])).s;

let n = 0;
async function member(first: string, opts: { cls?: string; onBoard?: boolean; number?: string } = {}) {
  n += 1;
  const number = opts.number ?? `ANON-TV${n}`;
  const id = (await one<{ id: string }>(
    `insert into public.members (clubfit_member_id, first_name, email, status, entitlements, show_on_leaderboard)
     values ($1, $2, $3, 'active', $4, $5) returning id`,
    [number, first, `tv${n}@example.test`, JSON.stringify({ current: true, member_class: opts.cls ?? "customer" }), opts.onBoard ?? true])).id;
  return { id, number };
}
let season: string;
let shown: { id: string; number: string }, hidden: { id: string; number: string }, staff: { id: string; number: string }, owner: { id: string; number: string };

beforeAll(async () => {
  db = (await migratedDb()).db;
  today = (await one<{ d: string }>("select public.gym_today()::text as d")).d;
  const starts = addDays(today, -3);
  // The migrations seed the real season; this test runs its own, around today's date.
  await db.exec("delete from public.seasons;");
  season = (await one<{ id: string }>(
    `insert into public.seasons (slug, name, label, starts_on, ends_on, target_sessions, away_per_week, holiday_weeks_max, mission_points, share_points, bonus_points)
     values ('test-tv', 'Test season', 'Test', $1, $2, 20, 1, 1, 10, 10, '{100,60,30}') returning id`, [starts, addDays(starts, 41)])).id;
  await db.query(
    "insert into public.season_missions (season_id, week, title, body, place, unlocks_on, points) values ($1, 1, 'Summer Benchmark', 'Row it', 'challenge', $2, 50)",
    [season, starts]);
  shown = await member("Sam");
  hidden = await member("Hidey", { onBoard: false });
  staff = await member("Coach", { cls: "staff" });
  owner = await member("Owner", { number: "ANON-OWNER" });
  await db.query("insert into public.non_competitors (member_number, reason, set_by) values ('ANON-OWNER', 'owner', 'test')");
  for (const m of [shown, hidden, staff, owner]) {
    await db.query("insert into public.season_members (season_id, member_id) values ($1, $2)", [season, m.id]);
    await db.query("insert into public.attendance_days (member_id, local_date, kinds, seq) values ($1, $2, '{gym}', 1)", [m.id, today]);
    await db.query("insert into public.points_ledger (member_id, amount, reason, source_type, source_id, created_at) values ($1, 40, 'Test', 'attendance_day', $2, now())",
      [m.id, `${m.id}:${today}#1`]);
    await db.query("insert into public.member_badges (member_id, badge, earned_at) values ($1, 'early-bird', now() - interval '1 day')", [m.id]);
  }
  await db.query("insert into public.profile_photos (member_id, photo_id, path, bytes) values ($1, gen_random_uuid(), 'a/shown.jpg', 10), ($2, gen_random_uuid(), 'a/hidden.jpg', 10)",
    [shown.id, hidden.id]);
}, 120_000);

describe("tv_snapshot: who the TV shows", () => {
  it("puts only opted-in competing members on the boards: never an opted-out member, staff or a non-competitor", async () => {
    const s = await snapshot();
    expect(s.week.map((r) => r.name)).toEqual(["Sam"]);
    expect(s.standings.map((r) => r.name)).toEqual(["Sam"]);
    expect(s.week[0]).toMatchObject({ place: 1, points: 40 });
    expect(s.week[0]!.photo).toEqual(expect.any(String));
  });
  it("lists this week's badges for the same members only", async () => {
    expect((await snapshot()).wins).toEqual([{ name: "Sam", badge: "early-bird", more: 0, photo: expect.any(String) }]);
  });
  it("shows the challenge of the current week, with its points and last day", async () => {
    expect((await snapshot()).challenge).toEqual({ week: 1, title: "Summer Benchmark", body: "Row it", points: 50, ends_on: addDays(today, 3) });
  });
  it("gives a board face only for a member the TV may show", async () => {
    const paths = await rows<{ p: string | null }>(
      "select public.tv_photo_path(pp.photo_id) as p from public.profile_photos pp order by pp.path desc");
    expect(paths.map((r) => r.p)).toEqual(["a/shown.jpg", null]);
  });
});

describe("the sync's daily TV numbers (tv.today)", () => {
  const send = (events: unknown[]) => one<{ r: Record<string, number> }>("select public.apply_tv_today($1::jsonb) as r", [JSON.stringify(events)]);
  it("maps all-time visits to opted-in competing members by member number; an unknown number is ignored", async () => {
    const allTime = [shown, hidden, staff, owner].map((m, i) => ({ memberNumber: m.number.toLowerCase(), visits: 100 - i }))
      .concat([{ memberNumber: "NOBODY", visits: 999 }]);
    expect((await send([{ event_id: `tv.today:${today}`, date: today, seq: 1, birthdays: [{ first: "Ruby", lastInitial: "S" }], all_time: allTime }])).r)
      .toEqual({ applied: 1, duplicate: 0, stale: 0, rejected: 0 });
    const s = await snapshot();
    expect(s.all_time).toEqual([{ place: 1, name: "Sam", visits: 100, photo: expect.any(String) }]);
    expect(s.birthdays).toEqual([{ first: "Ruby", lastInitial: "S" }]);
  });
  it("keeps the newest re-send for a day; a repeat or an older one changes nothing", async () => {
    expect((await send([{ event_id: `tv.today:${today}:3`, date: today, seq: 3, birthdays: [], all_time: [] }])).r).toMatchObject({ applied: 1 });
    expect((await send([{ event_id: `tv.today:${today}:2`, date: today, seq: 2, birthdays: [{ first: "Old", lastInitial: "" }], all_time: [] }])).r).toMatchObject({ stale: 1 });
    expect((await send([{ event_id: `tv.today:${today}:3`, date: today, seq: 3, birthdays: [], all_time: [] }])).r).toMatchObject({ duplicate: 1 });
    expect((await snapshot()).birthdays).toEqual([]);
  });
  it("shows birthdays on their own day only, and refuses a far-future day", async () => {
    await send([{ event_id: `tv.today:${addDays(today, -1)}`, date: addDays(today, -1), seq: 1, birthdays: [{ first: "Yesterday", lastInitial: "Y" }], all_time: [] }]);
    expect((await snapshot()).birthdays).toEqual([]);
    expect((await send([{ event_id: "tv.today:2099-01-01", date: "2099-01-01", seq: 1, birthdays: [], all_time: [] }])).r).toMatchObject({ rejected: 1 });
  });
});

describe("gym.month_total with today", () => {
  const send = (events: unknown[]) => one<{ r: Record<string, number> }>("select public.apply_gym_month_totals($1::jsonb) as r", [JSON.stringify(events)]);
  const month = () => `${today.slice(0, 8)}01`;
  it("shows today's check-ins only for today's count, and refuses more today than in the month", async () => {
    expect((await send([{ event_id: `gym.month_total:${month()}:${today}:9`, month: month(), as_of: today, member_days: 5, today: 6, seq: 9 }])).r).toMatchObject({ rejected: 1 });
    expect((await snapshot()).checkins_today).toBeNull();
    await send([{ event_id: `gym.month_total:${month()}:${today}`, month: month(), as_of: today, member_days: 300, today: 42, seq: 1 }]);
    expect((await snapshot()).checkins_today).toBe(42);
    expect((await snapshot(addDays(today, 1))).checkins_today).toBeNull();
  });
  it("still takes the old event without today", async () => {
    expect((await send([{ event_id: `gym.month_total:${month()}:${today}:2`, month: month(), as_of: today, member_days: 301, seq: 2 }])).r).toMatchObject({ applied: 1 });
    expect((await snapshot()).checkins_today).toBeNull();
  });
});

describe("announcements", () => {
  it("shows only those running now, in their order", async () => {
    await db.query(`insert into public.tv_announcements (title, image, starts_at, ends_at, sort_order) values
      ('Second', null, now() - interval '1 hour', now() + interval '1 day', 2),
      ('First', '/tv/christmas-rsvp-qr.png', now() - interval '1 hour', now() + interval '1 day', 1),
      ('Finished', null, now() - interval '2 days', now() - interval '1 day', 0),
      ('Not yet', null, now() + interval '1 day', now() + interval '2 days', 0)`);
    expect((await snapshot()).announcements.map((a) => [a.title, a.image])).toEqual([["First", "/tv/christmas-rsvp-qr.png"], ["Second", null]]);
  });
  it("removes one through tv_announcement_delete (no role deletes rows directly): true once, then false", async () => {
    const id = (await one<{ id: string }>("insert into public.tv_announcements (title, starts_at, ends_at) values ('Gone', now(), now() + interval '1 day') returning id")).id;
    await db.exec("set role service_role;");
    try {
      await expect(db.query("delete from public.tv_announcements where id = $1", [id])).rejects.toThrow(/permission denied/);
      expect((await one<{ r: boolean }>("select public.tv_announcement_delete($1) as r", [id])).r).toBe(true);
      expect((await one<{ r: boolean }>("select public.tv_announcement_delete($1) as r", [id])).r).toBe(false);
    } finally { await db.exec("reset role;"); }
  });
  it("refuses an image that isn't one of the app's own /tv/ pictures", async () => {
    await expect(db.query("insert into public.tv_announcements (title, image, starts_at, ends_at) values ('x', 'https://evil.example/x.png', now(), now() + interval '1 day')"))
      .rejects.toThrow(/check/);
  });
});

describe("who can call it", () => {
  it("visitors and members can't read the TV or its faces; the server role can", async () => {
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role};`);
      try {
        await expect(db.query("select public.tv_snapshot(current_date, now())")).rejects.toThrow(/permission denied/);
        await expect(db.query("select public.tv_photo_path(gen_random_uuid())")).rejects.toThrow(/permission denied/);
        await expect(db.query("select public.apply_tv_today('[]'::jsonb)")).rejects.toThrow(/permission denied/);
        await expect(db.query("select public.tv_announcement_delete(gen_random_uuid())")).rejects.toThrow(/permission denied/);
        await expect(db.query("select * from public.tv_announcements")).rejects.toThrow(/permission denied/);
      } finally { await db.exec("reset role;"); }
    }
    await db.exec("set role service_role;");
    try { expect((await one<{ s: Snapshot }>("select public.tv_snapshot(current_date, now()) as s")).s).toHaveProperty("week"); }
    finally { await db.exec("reset role;"); }
  });
});

// 20261210030000: a badge backfill put six of one member's badges on the screen. Now one card a person.
describe("tv_snapshot: this week's wins, one card a person", () => {
  it("shows each person once (newest badge, the best of a batch that landed together, and how many more), the newest six", async () => {
    await db.query(`insert into public.member_badges (member_id, badge, earned_at) values
      ($1, 'streak-4', now() - interval '2 hours'), ($1, 'streak-8', now() - interval '2 hours'),
      ($1, 'streak-12', now() - interval '2 hours'), ($1, 'core-mission', now() - interval '2 hours'),
      ($1, 'first-post', now() - interval '8 days')`, [shown.id]);
    await db.query("insert into public.member_badges (member_id, badge, earned_at) values ($1, 'streak-26', now() - interval '1 hour')", [hidden.id]);
    for (const [i, first] of ["Ava", "Ben", "Cal", "Dee", "Eli", "Fay"].entries()) {
      const m = await member(first);
      await db.query("insert into public.member_badges (member_id, badge, earned_at) values ($1, 'first-post', now() - make_interval(hours => $2::int))", [m.id, 3 + i]);
    }
    const card = (name: string) => ({ name, badge: "first-post", more: 0, photo: null });
    expect((await snapshot()).wins).toEqual([
      { name: "Sam", badge: "streak-12", more: 4, photo: expect.any(String) },
      card("Ava"), card("Ben"), card("Cal"), card("Dee"), card("Eli"),
    ]);
  });
});
