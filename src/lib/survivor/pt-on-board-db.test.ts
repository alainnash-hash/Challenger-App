// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb } from "../../../scripts/pglite-db.mjs";

// PT on the board (Nash, 15 Dec: "thats why we include pt and 1:1 coaching. encourage others who doesnt have free.
// book one."): the 1:1 coaching bonus, coach workouts and days whose only visit was PT count on the board and for the
// weekly top 3. Physio check-ups stay private (singlet only). A PT bonus paid after its week (a Sunday session the
// sync sends on Monday) counts in the week it was earned; bonuses paid before 15 Dec keep their paid day (Nash,
// 15 Dec: leave the pre-season ones). Against the real migrations in PGlite. Synthetic data only.

let db: PGlite;
const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rows<T>(sql, params))[0]!;
let n = 0;
async function member(): Promise<string> {
  n += 1;
  const auth = (await one<{ id: string }>("insert into auth.users (id) values (gen_random_uuid()) returning id")).id;
  return (await one<{ id: string }>(
    `insert into public.members (auth_user_id, clubfit_member_id, first_name, email, status, show_on_leaderboard, entitlements)
     values ($1, $2, 'Sam', $3, 'active', true, $4) returning id`,
    [auth, `ANON-PT${n}`, `pt${n}@example.test`, JSON.stringify({ current: true, member_class: "customer", plan_kind: "membership" })])).id;
}
// An attended day and its visit row, paid that evening as the sync would. The day's trigger pays the bonus missions
// itself (at now()); those rows are removed so each test writes its bonus rows with the paid time it needs.
async function day(m: string, date: string, kinds: string[]) {
  await db.query("insert into public.attendance_days (member_id, local_date, kinds, seq) values ($1, $2, $3, 1)", [m, date, kinds]);
  await db.query("delete from public.points_ledger where member_id = $1 and source_type = 'bonus_mission'", [m]);
  await ledger(m, 10, "attendance_day", `${m}:${date}#1`, `${date}T20:00:00+11:00`);
}
async function ledger(m: string, amount: number, type: string, sourceId: string, createdAt: string) {
  await db.query("insert into public.points_ledger (member_id, amount, reason, source_type, source_id, created_at) values ($1, $2, 'Test', $3, $4, $5)",
    [m, amount, type, sourceId, createdAt]);
}
let season: string;
const week = async (m: string, start: string) => (await one<{ sessions: number; points: number } | undefined>(
  "select s.sessions, s.points from public.seasons x, public.week_standings(x, $2) s where x.id = $1 and s.member_id = $3", [season, start, m]));
const ledgerPoints = async (from: string, to: string, pub: boolean, m: string) =>
  (await rows<{ points: number }>("select points from public.ledger_points($1, $2, $3, false, $4)", [from, to, pub, m]))[0]?.points ?? 0;

beforeAll(async () => {
  db = (await migratedDb()).db;
  // A February season, after the summer one, so nothing overlaps and every row is paid after 15 Dec.
  season = (await one<{ id: string }>(
    `insert into public.seasons (slug, name, label, starts_on, ends_on, target_sessions, away_per_week, holiday_weeks_max, mission_points, share_points, bonus_points)
     values ('test-pt', 'Test season', 'Test', '2027-02-01', '2027-02-28', 2, 1, 1, 10, 10, '{100,60,30}') returning id`)).id;
}, 120_000);

describe("PT on the board", () => {
  it("the 1:1 coaching bonus and coach workouts count on the board; the check-up counts for the member only", async () => {
    const m = await member();
    await db.query("insert into public.season_members (season_id, member_id) values ($1, $2)", [season, m]);
    await day(m, "2027-02-02", ["gym", "coaching"]);
    await ledger(m, 100, "bonus_mission", `${m}:coaching:2027-02-01#1`, "2027-02-02T10:00:00+11:00");
    await ledger(m, 50, "bonus_mission", `${m}:checkup:2027-02-01#1`, "2027-02-02T10:00:00+11:00");
    await ledger(m, 50, "workout", `${m}:workout-1`, "2027-02-02T10:00:00+11:00");
    expect(await week(m, "2027-02-01")).toEqual({ sessions: 1, points: 160 });
    expect(await ledgerPoints("2027-02-01", "2027-02-07", false, m)).toBe(210);
  });

  it("a day whose only visit was PT is a session with its visit points; a physio-only day still isn't", async () => {
    const m = await member();
    await db.query("insert into public.season_members (season_id, member_id) values ($1, $2)", [season, m]);
    await day(m, "2027-02-03", ["coaching"]);
    await day(m, "2027-02-04", ["physio"]);
    expect(await week(m, "2027-02-01")).toEqual({ sessions: 1, points: 10 });
  });

  it("a PT bonus paid after its week ends (a Sunday session sent on Monday) counts in the week it was earned", async () => {
    const m = await member();
    await db.query("insert into public.season_members (season_id, member_id) values ($1, $2)", [season, m]);
    await day(m, "2027-02-07", ["gym", "coaching"]);
    await ledger(m, 100, "bonus_mission", `${m}:coaching:2027-02-01#1`, "2027-02-08T07:00:00+11:00");
    expect(await week(m, "2027-02-01")).toEqual({ sessions: 1, points: 110 });
    expect((await week(m, "2027-02-08"))?.points ?? 0).toBe(0);
  });

  it("bonuses paid before 15 Dec keep their paid day (the pre-season ones stay, Nash 15 Dec)", async () => {
    const m = await member();
    await ledger(m, 100, "bonus_mission", `${m}:coaching:2026-11-30#1`, "2026-12-10T04:51:00+11:00");
    expect(await ledgerPoints("2026-12-07", "2026-12-20", false, m)).toBe(100);
    expect(await ledgerPoints("2026-12-07", "2026-12-20", true, m)).toBe(100);
  });

  // Nash, 15 Dec: "+100 every PT day", from week 1 (7 Dec); the pre-season week stays as paid (once a week).
  const ptBonus = async (m: string, weekStart: string) => (await one<{ s: number }>(
    "select coalesce(sum(amount), 0)::int as s from public.points_ledger where member_id = $1 and source_type = 'bonus_mission' and source_id like $2",
    [m, `${m}:coaching:${weekStart}#%`])).s;
  const attend = (m: string, date: string, kinds: string[]) =>
    db.query("insert into public.attendance_days (member_id, local_date, kinds, seq) values ($1, $2, $3, 1)", [m, date, kinds]);

  it("every PT day pays the coaching bonus, and a PT day taken away takes its bonus back", async () => {
    const m = await member();
    await attend(m, "2027-02-02", ["gym", "coaching"]);
    await attend(m, "2027-02-04", ["coaching"]);
    await attend(m, "2027-02-05", ["gym"]);
    expect(await ptBonus(m, "2027-02-01")).toBe(200);
    await db.query("delete from public.attendance_days where member_id = $1 and local_date = '2027-02-04'", [m]);
    expect(await ptBonus(m, "2027-02-01")).toBe(100);
  });

  it("the pre-season week (before 7 Dec) still pays the coaching bonus once", async () => {
    const m = await member();
    await attend(m, "2026-12-01", ["gym", "coaching"]);
    await attend(m, "2026-12-03", ["coaching"]);
    expect(await ptBonus(m, "2026-11-30")).toBe(100);
  });

  it("a bonus row of any other shape stays private and is dated by when it was paid", async () => {
    const m = await member();
    await ledger(m, 30, "bonus_mission", "pj-3", "2027-02-09T10:00:00+11:00");
    expect(await ledgerPoints("2027-02-08", "2027-02-14", true, m)).toBe(0);
    expect(await ledgerPoints("2027-02-08", "2027-02-14", false, m)).toBe(30);
  });
});
