// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb } from "../../../scripts/pglite-db.mjs";

// Staff "use app, never compete" (Nash, 8 Dec, via Jimmy): staff (ClubFit plan class "staff") and anyone on the
// not-competing list (by member number, so it holds before they link) keep the app and their own points, but never
// rank on a board, never take a weekly bonus, a season prize, the singlet or the gym-goal reward.
// Against the real migrations in PGlite, with a test season in the past so its weeks are finished.
// Synthetic data only: example.test emails, ANON member numbers.

let db: PGlite;
const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rows<T>(sql, params))[0]!;
async function as<T>(role: string, uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('app.uid', '${uid ?? ""}', false); set role ${role};`);
  try { return await fn(); } finally { await db.exec("reset role; select set_config('app.uid', '', false);"); }
}
type Member = { id: string; auth: string; number: string };
let n = 0;
async function member(memberClass: "customer" | "staff" = "customer", number?: string): Promise<Member> {
  n += 1;
  const num = number ?? `ANON-S${n}`;
  const auth = (await one<{ id: string }>("insert into auth.users (id) values (gen_random_uuid()) returning id")).id;
  const id = (await one<{ id: string }>(
    `insert into public.members (auth_user_id, clubfit_member_id, first_name, email, status, show_on_leaderboard, entitlements)
     values ($1, $2, 'Sam', $3, 'active', true, $4) returning id`,
    [auth, num, `staff${n}@example.test`, JSON.stringify({ current: true, member_class: memberClass, plan_kind: memberClass === "staff" ? "staff" : "membership" })])).id;
  return { id, auth, number: num };
}
// Visits on these days, worth `points` each (an attended day and its ledger row, as the sync would write them).
async function visits(m: Member, days: string[], points = 10) {
  for (const day of days) {
    await db.query("insert into public.attendance_days (member_id, local_date, kinds, seq) values ($1, $2, '{gym}', 1)", [m.id, day]);
    if (points > 0) await db.query("insert into public.points_ledger (member_id, amount, reason, source_type, source_id) values ($1, $2, 'Gym visit', 'attendance_day', $3)",
      [m.id, points, `${m.id}:${day}#1`]);
  }
}
let season: string;
const join = (m: Member) => db.query("insert into public.season_members (season_id, member_id) values ($1, $2)", [season, m.id]);
const competes = async (m: Member) => (await one<{ c: boolean }>("select public.member_competes($1) as c", [m.id])).c;

beforeAll(async () => {
  db = (await migratedDb()).db;
  // A finished four-week season in November (the seeded summer season starts in December, so no overlap).
  season = (await one<{ id: string }>(
    `insert into public.seasons (slug, name, label, starts_on, ends_on, target_sessions, away_per_week, holiday_weeks_max, mission_points, share_points, bonus_points)
     values ('test-past', 'Test season', 'Test', '2026-11-02', '2026-11-29', 2, 1, 1, 10, 10, '{100,60,30}') returning id`)).id;
}, 120_000);

describe("who competes", () => {
  it("a customer competes; ClubFit's staff class does not; a number on the not-competing list does not, linked or not", async () => {
    expect(await competes(await member())).toBe(true);
    expect(await competes(await member("staff"))).toBe(false);
    // Seeded for Nash (8 Dec): a customer plan, listed by number before he has linked.
    expect(await one("select member_number, reason from public.non_competitors where member_number = 'ASSE1882'")).toEqual({ member_number: "ASSE1882", reason: "owner" });
    expect(await competes(await member("customer", "ASSE1882"))).toBe(false);
    // Matched whatever the case of the number.
    await db.query("insert into public.non_competitors (member_number, reason, set_by) values ('ANON-LISTED', 'director', 'test')");
    expect(await competes(await member("customer", "anon-listed"))).toBe(false);
  });
  it("members can ask whether they compete, but can't read or change the list", async () => {
    const staff = await member("staff");
    const customer = await member();
    expect((await as("authenticated", staff.auth, () => one<{ c: boolean }>("select public.i_compete() as c"))).c).toBe(false);
    expect((await as("authenticated", customer.auth, () => one<{ c: boolean }>("select public.i_compete() as c"))).c).toBe(true);
    await expect(as("authenticated", customer.auth, () => rows("select * from public.non_competitors"))).rejects.toThrow(/permission denied/);
    await expect(as("authenticated", customer.auth, () => rows("select public.member_competes($1)", [customer.id]))).rejects.toThrow(/permission denied/);
    await expect(as("anon", null, () => rows("select public.i_compete()"))).rejects.toThrow(/permission denied/);
  });
});

describe("boards and awards", () => {
  it("a staff member top of the week gets no weekly bonus, and the next members take the places", async () => {
    const staff = await member("staff");
    const first = await member();
    const second = await member();
    for (const m of [staff, first, second]) await join(m);
    await visits(staff, ["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05"]);
    await visits(first, ["2026-11-02", "2026-11-03"]);
    await visits(second, ["2026-11-02"]);
    const standings = await rows<{ member_id: string }>("select s.member_id from public.seasons x, public.week_standings(x, '2026-11-02') s where x.id = $1", [season]);
    expect(standings.map((r) => r.member_id)).not.toContain(staff.id);
    expect(await one("select public.award_week_bonus('2026-11-02') as r")).toEqual({ r: { result: "awarded", winners: 2 } });
    const winners = await rows<{ member_id: string; rank: number }>("select member_id, rank from public.week_winners where week_start = '2026-11-02' order by rank");
    expect(winners).toEqual([{ member_id: first.id, rank: 1 }, { member_id: second.id, rank: 2 }]);
    expect((await one<{ c: number }>("select count(*)::int as c from public.points_ledger where member_id = $1 and source_type = 'week_bonus'", [staff.id])).c).toBe(0);
    // Their own visit points stay theirs (no existing points change).
    expect((await one<{ s: number }>("select sum(amount)::int as s from public.points_ledger where member_id = $1", [staff.id])).s).toBe(40);
  });
  it("a staff member never takes a season prize place", async () => {
    // Every week must be awarded first (the last week's bonus is part of the total).
    for (const week of ["2026-11-09", "2026-11-16", "2026-11-23"]) await rows("select public.award_week_bonus($1)", [week]);
    await one("select public.award_season_prizes()");
    const staffWinners = await one<{ c: number }>(
      `select count(*)::int as c from public.season_winners w join public.members m on m.id = w.member_id
       where w.season_id = $1 and m.entitlements->>'member_class' = 'staff'`, [season]);
    expect(staffWinners.c).toBe(0);
    expect((await one<{ c: number }>("select count(*)::int as c from public.season_winners where season_id = $1", [season])).c).toBeGreaterThan(0);
  });
  it("the boards members see leave staff out", async () => {
    const staff = await member("staff");
    const viewer = await member();
    for (const m of [staff, viewer]) await join(m);
    await visits(staff, ["2026-11-10", "2026-11-11"]);
    await visits(viewer, ["2026-11-10"]);
    const ids = await rows<{ member_id: string }>("select s.member_id from public.seasons x, public.season_standings(x) s where x.id = $1", [season]);
    expect(ids.map((r) => r.member_id)).not.toContain(staff.id);
    expect(ids.map((r) => r.member_id)).toContain(viewer.id);
  });
});

describe("the singlet and the gym goal", () => {
  // Nash, 8 Dec (via Jimmy): "just let them pick we just remove them from the dashboard list for just members".
  it("a coach picks and changes a singlet size like anyone joined, and the size is kept", async () => {
    const running = (await one<{ id: string }>("select id from public.seasons where slug = 'summer-survivor-2026'")).id;
    const staff = await member("staff");
    const customer = await member();
    for (const m of [staff, customer]) await db.query("insert into public.season_members (season_id, member_id) values ($1, $2)", [running, m.id]);
    const order = (m: Member) => as("authenticated", m.auth, () => one<{ r: { result: string } }>("select public.set_singlet_size('mens-m') as r")).then((x) => x.r.result);
    expect(await order(staff)).toBe("saved");
    expect(await order(customer)).toBe("saved");
    expect((await as("authenticated", staff.auth, () => one<{ r: { result: string } }>("select public.set_singlet_size('womens-l') as r"))).r.result).toBe("saved");
    expect((await one<{ s: string }>("select singlet_size as s from public.season_members where member_id = $1", [staff.id])).s).toBe("womens-l");
  });
  it("the month's gym-goal reward goes to members with enough visits, never staff", async () => {
    const staff = await member("staff");
    const customer = await member();
    await visits(staff, ["2026-10-05", "2026-10-06"], 0);
    await visits(customer, ["2026-10-05", "2026-10-06"], 0);
    await db.query("insert into public.community_goals (month, target, reward, min_visits) values ('2026-10-01', 1, 'bragging rights', 2)");
    await one("select public.award_community_goal()");
    const got = await rows<{ member_id: string }>("select member_id from public.member_rewards where kind = 'goal' and ref = '2026-10'");
    expect(got.map((r) => r.member_id)).toContain(customer.id);
    expect(got.map((r) => r.member_id)).not.toContain(staff.id);
  });
});

describe("the staff switch", () => {
  it("staff can take a number off or put it back, kept by number (the admin route audits each change)", async () => {
    const m = await member();
    expect(await one("select public.admin_set_competes($1, false, 'Front desk') as r", [m.number.toLowerCase()])).toEqual({ r: { result: "not_competing" } });
    expect(await competes(m)).toBe(false);
    expect(await one("select public.admin_set_competes($1, true, 'Front desk') as r", [m.number])).toEqual({ r: { result: "competes" } });
    expect(await competes(m)).toBe(true);
    // A number not in the app yet can be listed ahead (like Nash before he links).
    expect(await one("select public.admin_set_competes('ANON-LATER', false, 'Front desk') as r")).toEqual({ r: { result: "not_competing" } });
    // Staff class always wins: putting a staff member "back" changes nothing, and says so.
    const staff = await member("staff");
    expect(await one("select public.admin_set_competes($1, true, 'Front desk') as r", [staff.number])).toEqual({ r: { result: "staff_plan" } });
    expect(await competes(staff)).toBe(false);
    await expect(as("authenticated", m.auth, () => rows("select public.admin_set_competes($1, true, 'x')", [m.number]))).rejects.toThrow(/permission denied/);
  });
});

describe("the Coach label in Community", () => {
  it("marks posts and replies by anyone who doesn't compete, and no one else", async () => {
    const coach = await member("staff");
    const listed = await member("customer", "ANON-OWNER");
    await db.query("insert into public.non_competitors (member_number, reason, set_by) values ('ANON-OWNER', 'owner', 'test')");
    const customer = await member();
    const post = async (m: Member, body: string) => (await one<{ id: string }>("insert into public.community_posts (member_id, body) values ($1, $2) returning id", [m.id, body])).id;
    const coachPost = await post(coach, "Coach tip of the day");
    const memberPost = await post(customer, "Leg day done");
    await db.query("insert into public.community_replies (post_id, member_id, body) values ($1, $2, 'Nice work'), ($1, $3, 'Thanks!')", [memberPost, listed.id, customer.id]);
    const feed = await as("authenticated", customer.auth, () => rows<{ id: string; coach: boolean; replies: { body: string; coach: boolean }[] }>("select id, coach, replies from public.community_feed(50)"));
    expect(feed.find((p) => p.id === coachPost)?.coach).toBe(true);
    const mine = feed.find((p) => p.id === memberPost)!;
    expect(mine.coach).toBe(false);
    expect(mine.replies.map((r) => [r.body, r.coach]).sort()).toEqual([["Nice work", true], ["Thanks!", false]]);
  });
});

// Jimmy's check (8 Dec): leaving the standings must not empty a coach's own numbers. Their Survivor card reads
// own_season_sessions and my_season_points (-> own_season_points), which read their own days and ledger, never the standings.
describe("a coach's own progress", () => {
  it("still shows their own sessions and points, while the standings leave them out", async () => {
    const coach = await member("staff");
    await join(coach);
    await visits(coach, ["2026-11-17", "2026-11-18", "2026-11-19"], 25);
    const own = await one<{ sessions: number; points: number }>(
      "select public.own_season_sessions(x, $2) as sessions, public.own_season_points(x, $2) as points from public.seasons x where x.id = $1", [season, coach.id]);
    expect(own).toEqual({ sessions: 3, points: 75 });
    const standing = await rows("select 1 from public.seasons x, public.season_standings(x) s where x.id = $1 and s.member_id = $2", [season, coach.id]);
    expect(standing).toHaveLength(0);
  });
});
