// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb } from "../../../scripts/pglite-db.mjs";

// Bring a friend and the comeback bonus (Nash, 15 Dec). Referrals: the member names a friend in the app; staff tick
// "came in" (+100, no limit), "joined" with the new member number (one referrer per new member) and "payout given";
// the app never says what the payout is. Comeback: the first visit after 14+ days away pays +30, from 15 Dec; holiday
// weeks don't count as away. Against the real migrations in PGlite. Synthetic data only.

let db: PGlite;
const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rows<T>(sql, params))[0]!;
async function as<T>(role: string, uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('app.uid', '${uid ?? ""}', false); set role ${role};`);
  try { return await fn(); } finally { await db.exec("reset role; select set_config('app.uid', '', false);"); }
}
type Member = { id: string; auth: string; number: string };
let n = 0;
async function member(): Promise<Member> {
  n += 1;
  const number = `ANON-R${n}`;
  const auth = (await one<{ id: string }>("insert into auth.users (id) values (gen_random_uuid()) returning id")).id;
  const id = (await one<{ id: string }>(
    `insert into public.members (auth_user_id, clubfit_member_id, first_name, email, status, show_on_leaderboard, entitlements)
     values ($1, $2, 'Sam', $3, 'active', true, $4) returning id`,
    [auth, number, `ref${n}@example.test`, JSON.stringify({ current: true, member_class: "customer", plan_kind: "membership" })])).id;
  return { id, auth, number };
}
const refer = (m: Member, name: string) => as("authenticated", m.auth, async () =>
  (await one<{ r: { result: string } }>("select public.refer_friend($1) as r", [name])).r.result);
type Mine = { id: string; name: string; state: string; points: number | null };
const mine = (m: Member) => as("authenticated", m.auth, async () => (await one<{ r: Mine[] }>("select public.my_referrals() as r")).r);
const step = async (id: string, stepName: string, number: string | null = null) =>
  (await one<{ r: { result: string } }>("select public.admin_referral_step($1, $2, $3, 'Evan') as r", [id, stepName, number])).r.result;
const sum = async (m: Member, type: string) =>
  (await one<{ s: number }>("select coalesce(sum(amount), 0)::int as s from public.points_ledger where member_id = $1 and source_type = $2", [m.id, type])).s;
const boardPoints = async (m: Member, from: string, to: string) =>
  (await rows<{ points: number }>("select points from public.ledger_points($1, $2, true, false, $3)", [from, to, m.id]))[0]?.points ?? 0;

beforeAll(async () => {
  db = (await migratedDb()).db;
  await db.exec("update public.settings set points_start_date = '2026-12-01'");
}, 120_000);

describe("bring a friend", () => {
  it("a member names a friend; it waits for staff, with no points yet", async () => {
    const m = await member();
    expect(await refer(m, "  Sarah   O'Neil ")).toBe("referred");
    expect(await mine(m)).toEqual([expect.objectContaining({ name: "Sarah O'Neil", state: "named", points: null })]);
    expect(await sum(m, "referral")).toBe(0);
  });

  it("refuses an empty, odd or over-long name, a member who isn't linked, and an 11th name still waiting", async () => {
    const m = await member();
    for (const bad of ["", "   ", "123", "<b>Sam</b>", "a".repeat(61)]) expect(await refer(m, bad)).toBe("invalid");
    expect(await as("authenticated", null, async () => (await one<{ r: { result: string } }>("select public.refer_friend('Sam') as r")).r.result)).toBe("not_linked");
    for (let i = 0; i < 10; i += 1) expect(await refer(m, `Friend ${String.fromCharCode(65 + i)}`)).toBe("referred");
    expect(await refer(m, "One More")).toBe("limit");
  });

  it("came in pays +100 on the board, once; undo takes it back; each friend brought pays again", async () => {
    const m = await member();
    await refer(m, "Alex");
    await refer(m, "Bea");
    const [bea, alex] = await mine(m);
    expect(await step(alex!.id, "came_in")).toBe("done");
    expect(await step(alex!.id, "came_in")).toBe("already");
    expect(await sum(m, "referral")).toBe(100);
    expect(await boardPoints(m, "2026-12-01", "2099-12-31")).toBe(100);
    expect(await step(alex!.id, "undo_came_in")).toBe("done");
    expect(await sum(m, "referral")).toBe(0);
    expect(await step(alex!.id, "came_in")).toBe("done");
    expect(await step(bea!.id, "came_in")).toBe("done");
    expect(await sum(m, "referral")).toBe(200);
    expect((await mine(m)).map((r) => [r.name, r.state, r.points])).toEqual([["Bea", "came_in", 100], ["Alex", "came_in", 100]]);
  });

  it("joined takes the new member number once (one referrer per new member), never the member's own; then the payout", async () => {
    const m = await member();
    const other = await member();
    await refer(m, "Cal");
    await refer(other, "Cal");
    const [cal] = await mine(m);
    const [cal2] = await mine(other);
    expect(await step(cal!.id, "payout_given")).toBe("not_joined");
    expect(await step(cal!.id, "joined", m.number)).toBe("invalid");
    expect(await step(cal!.id, "joined", "bad number!")).toBe("invalid");
    // Joined without a "came in" first still pays the friend's points.
    expect(await step(cal!.id, "joined", "asse9001")).toBe("done");
    expect(await sum(m, "referral")).toBe(100);
    expect(await step(cal!.id, "joined", "ASSE9001")).toBe("already");
    expect(await step(cal2!.id, "joined", "ASSE9001")).toBe("taken");
    expect(await step(cal!.id, "undo_came_in")).toBe("invalid");
    expect(await step(cal!.id, "payout_given")).toBe("done");
    expect(await step(cal!.id, "payout_given")).toBe("already");
    // The member sees "joined"; nothing about the payout.
    const [shown] = await mine(m);
    expect(shown).toEqual(expect.objectContaining({ state: "joined", points: 100 }));
    expect(JSON.stringify(shown)).not.toMatch(/payout/i);
  });

  it("dismiss hides a mistaken name and takes its points back; not once the friend has joined", async () => {
    const m = await member();
    await refer(m, "Dee");
    const [dee] = await mine(m);
    await step(dee!.id, "came_in");
    expect(await step(dee!.id, "dismiss")).toBe("done");
    expect(await sum(m, "referral")).toBe(0);
    expect(await mine(m)).toEqual([]);
    expect(await step(dee!.id, "came_in")).toBe("dismissed");
    expect(await step("00000000-0000-0000-0000-000000000000", "came_in")).toBe("not_found");
    expect(await step(dee!.id, "launch")).toBe("invalid");
  });

  it("members can't read the table or run a staff step", async () => {
    const m = await member();
    await expect(as("authenticated", m.auth, () => rows("select * from public.referrals"))).rejects.toThrow(/permission denied/);
    await expect(as("authenticated", m.auth, () => rows("select public.admin_referral_step(gen_random_uuid(), 'came_in', null, 'x')"))).rejects.toThrow(/permission denied/);
    await expect(as("authenticated", m.auth, () => rows("select public.admin_referrals('all', 10)"))).rejects.toThrow(/permission denied/);
  });
});

describe("comeback bonus", () => {
  const visit = (m: Member, day: string, kinds = ["gym"]) =>
    db.query("insert into public.attendance_days (member_id, local_date, kinds, seq) values ($1, $2, $3, 1)", [m.id, day, kinds]);
  const comeback = async (m: Member) => (await rows<{ day: string; s: number }>(
    `select split_part(split_part(source_id, ':', 2), '#', 1) as day, sum(amount)::int as s from public.points_ledger
     where member_id = $1 and source_type = 'comeback' group by 1 having sum(amount) <> 0 order by 1`, [m.id])).map((r) => [r.day, r.s]);

  it("the first visit after 14+ days away pays +30, on the board on that day; 13 days doesn't", async () => {
    const m = await member();
    await visit(m, "2027-01-01");
    await visit(m, "2027-01-15"); // 13 days away
    await visit(m, "2027-02-01"); // 16 days away
    expect(await comeback(m)).toEqual([["2027-02-01", 30]]);
    // Counted on the day of the visit (the test's rows are written today, so the range starts before them).
    expect(await boardPoints(m, "2026-12-01", "2027-02-07")).toBe(30);
    expect(await boardPoints(m, "2026-12-01", "2027-01-31")).toBe(0);
  });

  it("a day that arrives late and fills the gap takes the bonus back; taking it away again pays it", async () => {
    const m = await member();
    await visit(m, "2027-03-01");
    await visit(m, "2027-03-20");
    expect(await comeback(m)).toEqual([["2027-03-20", 30]]);
    await visit(m, "2027-03-10");
    expect(await comeback(m)).toEqual([]);
    await db.query("delete from public.attendance_days where member_id = $1 and local_date = '2027-03-10'", [m.id]);
    expect(await comeback(m)).toEqual([["2027-03-20", 30]]);
  });

  it("days in a holiday week don't count as away; a physio-only day isn't a visit", async () => {
    const m = await member();
    const season = (await one<{ id: string }>(
      `insert into public.seasons (slug, name, label, starts_on, ends_on, target_sessions, away_per_week, holiday_weeks_max, mission_points, share_points, bonus_points)
       values ('test-comeback', 'Test', 'Test', '2027-04-05', '2027-05-30', 2, 1, 1, 10, 10, '{100,60,30}') returning id`)).id;
    await db.query("insert into public.holiday_weeks (season_id, member_id, week_start) values ($1, $2, '2027-04-12')", [season, m.id]);
    await visit(m, "2027-04-05");
    await visit(m, "2027-04-26"); // 20 days away, 7 of them on holiday: 13
    const other = await member();
    await visit(other, "2027-04-05");
    await visit(other, "2027-04-12", ["physio"]);
    await visit(other, "2027-04-20"); // 14 days since the last gym visit
    expect(await comeback(m)).toEqual([]);
    expect(await comeback(other)).toEqual([["2027-04-20", 30]]);
  });

  it("pays nothing for a return before 15 Dec, or for a member's first ever visit", async () => {
    const m = await member();
    await visit(m, "2026-11-01");
    await visit(m, "2026-12-10");
    const fresh = await member();
    await visit(fresh, "2027-01-05");
    expect(await comeback(m)).toEqual([]);
    expect(await comeback(fresh)).toEqual([]);
  });
});
