// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb } from "../../../scripts/pglite-db.mjs";
import { pointsForDay, type AttendanceKind } from "@/lib/domain/attendance";

// Manual recovery room logging (migration 20261211010000_recovery_self_logs), against the real migrations in PGlite:
// once a day, undo and log again, the change counter, tombstones, who may log, and the points a day is worth with a
// self-log (the contract with the sync, 10 Dec; Nash, 11 Dec). Synthetic data only: example.test emails, ANON numbers.

let db: PGlite;
const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rows<T>(sql, params))[0]!;
const errorOf = async (fn: () => Promise<unknown>) => { try { await fn(); return ""; } catch (e) { return e instanceof Error ? e.message : String(e); } };
async function as<T>(role: string, uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('app.uid', '${uid ?? ""}', false); set role ${role};`);
  try { return await fn(); } finally { await db.exec("reset role; select set_config('app.uid', '', false);"); }
}

type Member = { id: string; auth: string; number: string };
let n = 0;
async function member(opts: { recovery?: boolean; current?: boolean; cls?: string; status?: string; number?: string } = {}): Promise<Member> {
  n += 1;
  const number = opts.number ?? `ANON-R${n}`;
  const auth = (await one<{ id: string }>("insert into auth.users (id) values (gen_random_uuid()) returning id")).id;
  const entitlements = { current: opts.current ?? true, recovery_access: opts.recovery ?? true, member_class: opts.cls ?? "customer" };
  const id = (await one<{ id: string }>(
    "insert into public.members (auth_user_id, clubfit_member_id, first_name, email, status, entitlements) values ($1, $2, 'Sam', $3, $4, $5) returning id",
    [auth, number, `recovery${n}@example.test`, opts.status ?? "active", JSON.stringify(entitlements)])).id;
  return { id, auth, number };
}
const log = (m: Member, source = "app") => as("authenticated", m.auth, () => one<{ r: Record<string, unknown> }>("select public.recovery_log_today($1) as r", [source])).then((x) => x.r);
const undo = (m: Member) => as("authenticated", m.auth, () => one<{ r: Record<string, unknown> }>("select public.recovery_undo_today() as r")).then((x) => x.r);
const state = (m: Member) => as("authenticated", m.auth, () => one<{ r: Record<string, unknown> }>("select public.my_recovery_today() as r")).then((x) => x.r);
const staffRemove = (number: string, day: string) => one<{ r: Record<string, unknown> }>("select public.admin_recovery_remove($1, $2::date) as r", [number, day]).then((x) => x.r);
const balance = async (m: Member) => Number((await one<{ s: string }>("select coalesce(sum(amount), 0)::text as s from public.points_ledger where member_id = $1", [m.id])).s);
const day = async (m: Member, date: string) => (await rows<{ kinds: string[]; early_bird: boolean; recovery_from_log: boolean }>(
  "select kinds, early_bird, recovery_from_log from public.attendance_days where member_id = $1 and local_date = $2", [m.id, date]))[0] ?? null;
const logsOf = (m: Member) => rows<{ id: string; seq: string; day: string; source: string; removed_at: string | null; removed_by: string | null }>(
  "select id, seq::text, day::text, source, removed_at::text, removed_by from public.recovery_logs where member = $1 order by seq", [m.number]);
let rules: { pointsStartDate: string | null; checkin: number; recovery: number };
let syncSeq = 100;
// The webhook's receiver exactly as the route calls it: the points worked out by pointsForDay from the sync's kinds.
async function syncDay(m: Member, date: string, kinds: AttendanceKind[], earlyBird?: boolean) {
  syncSeq += 1;
  return (await one<{ r: Record<string, unknown> }>("select public.apply_attendance_days($1::jsonb) as r", [JSON.stringify([{
    event_id: `ev-${m.number}-${syncSeq}`, member: m.number, date, kinds, seq: syncSeq, points: pointsForDay(date, kinds, rules),
    ...(earlyBird === undefined ? {} : { early_bird: earlyBird }),
  }])])).r;
}
let today: string;

beforeAll(async () => {
  db = (await migratedDb()).db;
  today = (await one<{ d: string }>("select public.gym_today()::text as d")).d;
  const s = await one<{ points_start_date: string; points_checkin: number; points_recovery: number }>(
    "select points_start_date::text, points_checkin, points_recovery from public.settings");
  rules = { pointsStartDate: s.points_start_date, checkin: s.points_checkin, recovery: s.points_recovery };
}, 120_000);

describe("logging recovery: once a day, undo, the change counter", () => {
  it("logs today once; a second log (any source) is 'already'; the day is the Melbourne day", async () => {
    const m = await member();
    expect(await log(m, "qr")).toEqual({ result: "logged", day: today, points: 25 });
    expect(await log(m, "app")).toEqual({ result: "already", day: today });
    expect(await log(m, "qr")).toEqual({ result: "already", day: today });
    const [only] = await logsOf(m);
    expect(await logsOf(m)).toHaveLength(1);
    expect(only).toMatchObject({ day: today, source: "qr", removed_at: null, removed_by: null });
    expect(await state(m)).toEqual({ state: "logged", day: today });
  });
  it("undo removes it (kept, removed_by member), then a new log is a new row; the old one stays removed", async () => {
    const m = await member();
    await log(m);
    expect(await undo(m)).toEqual({ result: "removed", points: -25 });
    expect(await undo(m)).toEqual({ result: "none" });
    expect(await state(m)).toEqual({ state: "open", day: today });
    expect(await log(m, "qr")).toEqual({ result: "logged", day: today, points: 25 });
    const [first, second] = await logsOf(m);
    expect(first).toMatchObject({ removed_by: "member", source: "app" });
    expect(first!.removed_at).not.toBeNull();
    expect(second).toMatchObject({ removed_at: null, source: "qr" });
    expect(second!.id).not.toBe(first!.id);
  });
  it("seq is bumped on a log AND on its removal, always upwards", async () => {
    const m = await member();
    const before = Number((await one<{ last: string }>("select last::text from public.recovery_log_seq")).last);
    await log(m);
    const [created] = await logsOf(m);
    expect(Number(created!.seq)).toBe(before + 1);
    await undo(m);
    const [removed] = await logsOf(m);
    expect(removed!.id).toBe(created!.id);
    expect(Number(removed!.seq)).toBe(before + 2);
    await log(m);
    expect((await logsOf(m)).map((r) => Number(r.seq))).toEqual([before + 2, before + 3]);
  });
  it("a log is never deleted, never brought back, never changed; nothing else may write the table", async () => {
    const m = await member();
    await log(m);
    await undo(m);
    const [row] = await logsOf(m);
    expect(await errorOf(() => rows("delete from public.recovery_logs where id = $1", [row!.id]))).toMatch(/never deleted/);
    expect(await errorOf(() => rows("update public.recovery_logs set removed_at = null, removed_by = null, seq = seq + 1000 where id = $1", [row!.id]))).toMatch(/stays removed/);
    expect(await errorOf(() => rows("update public.recovery_logs set day = day - 1 where id = $1", [row!.id]))).toMatch(/never changes/);
    expect(await errorOf(() => rows("insert into public.recovery_logs (member, day, source, seq, created_at) values ('ANON-X', '2026-12-10', 'app', 999999, '2026-12-10T14:30:00Z')")))
      .toMatch(/check constraint/);   // 01:30 on the 11th in Melbourne: not the day it says
    for (const role of ["authenticated", "anon"]) {
      expect(await errorOf(() => as(role, m.auth, () => rows("select * from public.recovery_logs")))).toMatch(/permission denied/);
      expect(await errorOf(() => as(role, m.auth, () => rows("insert into public.recovery_logs (member, day, source, seq) values ('ANON-X', current_date, 'app', 999998)")))).toMatch(/permission denied/);
    }
    expect(await errorOf(() => as("service_role", null, () => rows("update public.recovery_logs set source = 'qr'")))).toMatch(/permission denied/);
    expect(await errorOf(() => as("anon", null, () => rows("select public.recovery_log_today('app')")))).toMatch(/permission denied/);
    expect(await errorOf(() => as("authenticated", m.auth, () => rows("select public.admin_recovery_remove('ANON-X', current_date)")))).toMatch(/permission denied/);
    expect(await errorOf(() => log(m, "door"))).toMatch(/invalid recovery source/);
  });
});

describe("who may log", () => {
  it("only a linked member on a plan with the Recovery Room and a current membership; never staff or a non-competitor", async () => {
    const noPlan = await member({ recovery: false });
    expect(await log(noPlan)).toEqual({ result: "not_eligible" });
    expect(await state(noPlan)).toEqual({ state: "not_eligible", day: today });
    expect(await log(await member({ current: false }))).toEqual({ result: "not_eligible" });
    const staff = await member({ cls: "staff" });
    expect(await log(staff)).toEqual({ result: "staff" });
    expect(await state(staff)).toEqual({ state: "staff", day: today });
    const owner = await member({ number: "ANON-OWNER-R" });
    await db.query("insert into public.non_competitors (member_number, reason, set_by) values ('ANON-OWNER-R', 'test', 'test')");
    expect(await log(owner)).toEqual({ result: "staff" });
    const pending = await member({ status: "pending_link" });
    expect(await log(pending)).toEqual({ result: "not_linked" });
    expect(await state(pending)).toEqual({ state: "not_linked" });
    expect(await undo(pending)).toEqual({ result: "not_linked" });
    expect(Number((await one<{ c: string }>("select count(*)::text as c from public.recovery_logs where member = any($1)",
      [[noPlan.number, staff.number, owner.number, pending.number]])).c)).toBe(0);
    expect(await balance(noPlan) + await balance(staff) + await balance(owner)).toBe(0);
  });
});

describe("points: a self-log counts like a recovery door scan, once", () => {
  it("an empty day + a log = 25; undo takes all 25 back", async () => {
    const m = await member();
    await log(m);
    expect(await balance(m)).toBe(25);
    expect(await day(m, today)).toEqual({ kinds: ["recovery"], early_bird: false, recovery_from_log: true });
    await undo(m);
    expect(await balance(m)).toBe(0);
    expect(await day(m, today)).toEqual({ kinds: [], early_bird: false, recovery_from_log: false });
  });
  it("a gym day (10) + a log = 25; undo takes the 15 back", async () => {
    const m = await member();
    await syncDay(m, today, ["gym"]);
    expect(await balance(m)).toBe(10);
    expect(await log(m)).toEqual({ result: "logged", day: today, points: 15 });
    expect(await balance(m)).toBe(25);
    expect((await day(m, today))!.kinds).toEqual(["gym", "recovery"]);
    await undo(m);
    expect(await balance(m)).toBe(10);
    expect(await day(m, today)).toMatchObject({ kinds: ["gym"], recovery_from_log: false });
  });
  it("a door-scanned recovery day stays 25 with a log (never double), and its undo changes nothing", async () => {
    const m = await member();
    await syncDay(m, today, ["gym", "recovery"]);
    expect(await balance(m)).toBe(25);
    expect(await log(m)).toEqual({ result: "logged", day: today, points: 0 });
    expect(await balance(m)).toBe(25);
    expect(await day(m, today)).toMatchObject({ kinds: ["gym", "recovery"], recovery_from_log: false });
    await undo(m);
    expect(await balance(m)).toBe(25);
  });
  it("the sync's echo of the logged day (kind recovery) changes nothing; later sync news keeps the log's 'recovery'", async () => {
    const m = await member();
    await log(m);
    expect(await syncDay(m, today, ["recovery"])).toMatchObject({ applied: 1 });
    expect(await balance(m)).toBe(25);
    expect(await day(m, today)).toMatchObject({ kinds: ["recovery"], recovery_from_log: false });
    await syncDay(m, today, ["gym", "recovery"]);
    expect(await balance(m)).toBe(25);
    // The sync drops 'recovery' (say, its copy was removed) while the log here is still live: still 25, not 10.
    await syncDay(m, today, ["gym"]);
    expect(await balance(m)).toBe(25);
    expect(await day(m, today)).toMatchObject({ kinds: ["gym", "recovery"], recovery_from_log: true });
    // And the sync says the day no longer counts at all: the live log alone is still worth 25.
    await syncDay(m, today, []);
    expect(await balance(m)).toBe(25);
    await undo(m);
    expect(await balance(m)).toBe(0);
  });
  it("a gym scan arriving after the log adds nothing more (25, not 35)", async () => {
    const m = await member();
    await log(m);
    await syncDay(m, today, ["gym"]);
    expect(await balance(m)).toBe(25);
  });
  it("Early Bird never comes from a self-log: the flag is the sync's, and only on its own gym or recovery days", async () => {
    const m = await member();
    await log(m);
    expect((await day(m, today))!.early_bird).toBe(false);
    // An early flag on a day the sync itself has no gym or recovery visit for is dropped, self-log or not.
    await syncDay(m, today, ["coaching"], true);
    expect(await day(m, today)).toMatchObject({ kinds: ["coaching", "recovery"], early_bird: false, recovery_from_log: true });
    await syncDay(m, today, [], true);
    expect((await day(m, today))!.early_bird).toBe(false);
  });
  it("the database's day_points is the webhook's pointsForDay", async () => {
    const kindSets: AttendanceKind[][] = [[], ["gym"], ["recovery"], ["gym", "recovery"], ["physio"], ["coaching", "recovery"], ["logged"]];
    for (const date of ["2026-11-30", "2026-12-01", today])
      for (const kinds of kindSets) {
        const sql = Number((await one<{ p: number }>("select public.day_points($1::date, $2::text[]) as p", [date, kinds])).p);
        expect(sql, `${date} ${kinds.join("+")}`).toBe(pointsForDay(date, kinds, rules));
      }
  });
});

describe("staff undo (admin_recovery_remove)", () => {
  it("removes the live log as staff and takes its points back; a second time is 'none'; an unknown number is not_found", async () => {
    const m = await member();
    await syncDay(m, today, ["gym"]);
    await log(m);
    expect(await staffRemove(m.number.toLowerCase(), today)).toEqual({ result: "removed" });
    expect(await balance(m)).toBe(10);
    expect((await logsOf(m))[0]).toMatchObject({ removed_by: "staff" });
    expect(await staffRemove(m.number, today)).toEqual({ result: "none" });
    expect(await staffRemove(m.number, "2026-12-01")).toEqual({ result: "none" });
    expect(await staffRemove("ANON-NOBODY", today)).toEqual({ result: "not_found" });
    expect(await state(m)).toEqual({ state: "open", day: today });
  });
  it("a link that changes (unlink) removes the account's live logs as staff, with a new seq", async () => {
    const m = await member();
    await log(m);
    const [before] = await logsOf(m);
    const out = await one<{ r: { state: string } }>("select public.unlink_member($1, gen_random_uuid()) as r", [m.id]);
    expect(out.r.state).toBe("unlinked");
    const [after] = await logsOf(m);
    expect(after).toMatchObject({ id: before!.id, removed_by: "staff" });
    expect(Number(after!.seq)).toBeGreaterThan(Number(before!.seq));
    expect(await balance(m)).toBe(0);
    // The number still has a log, so staff asking about it get 'none', not not_found.
    expect(await staffRemove(m.number, today)).toEqual({ result: "none" });
  });
});
