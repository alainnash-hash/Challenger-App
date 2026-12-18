// @vitest-environment node
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb } from "../../../scripts/pglite-db.mjs";

// Bring a friend v2 (Nash, 17 Dec: "his friends scans their code on their phone ... that member gets the points once
// his friends signs up"; 18 Dec: a paid trial or membership earns +200 and a free session the day it starts). A member's
// code, the friend's form, the sync's steps, the +200, staff taking it back, and the 60-day expiry. Against the real migrations in PGlite. Synthetic data only.

let db: PGlite;
const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rows<T>(sql, params))[0]!;
async function as<T>(role: string, uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('app.uid', '${uid ?? ""}', false); set role ${role};`);
  try { return await fn(); } finally { await db.exec("reset role; select set_config('app.uid', '', false);"); }
}
type Member = { id: string; auth: string; number: string; email: string };
let n = 0;
async function member(): Promise<Member> {
  n += 1;
  const number = `ANON-F${n}`;
  const email = `friendref${n}@example.test`;
  const auth = (await one<{ id: string }>("insert into auth.users (id) values (gen_random_uuid()) returning id")).id;
  const id = (await one<{ id: string }>(
    `insert into public.members (auth_user_id, clubfit_member_id, first_name, email, status, show_on_leaderboard, entitlements)
     values ($1, $2, 'Sam', $3, 'active', true, $4) returning id`,
    [auth, number, email, JSON.stringify({ current: true, member_class: "customer", plan_kind: "membership" })])).id;
  return { id, auth, number, email };
}
const cardOn = (on: boolean) => db.exec(`update public.settings set referral_card_on = ${on}`);
const code = (m: Member) => as("authenticated", m.auth, async () =>
  (await one<{ r: { result: string; code?: string } }>("select public.my_referral_code() as r")).r);
type Invite = { id: string; firstName: string; invitedOn: string; status: string; points: number | null };
const mine = (m: Member) => as("authenticated", m.auth, async () =>
  (await one<{ r: Invite[] }>("select public.my_referral_invites() as r")).r);
const submit = async (c: string, first: string, last: string, email: string, mobile: string) =>
  (await one<{ r: { result: string } }>("select public.submit_referral_invite($1, $2, $3, $4, $5) as r", [c, first, last, email, mobile])).r.result;
const target = async (c: string) => (await one<{ r: { firstName: string | null } | null }>("select public.referral_invite_target($1) as r", [c])).r;
let mobiles = 0;
const nextMobile = () => `+6141${String(++mobiles).padStart(7, "0")}`;
// A friend who left their details, with a fresh email and mobile; returns the invite id.
async function invite(m: Member, first = "Alex") {
  const c = (await code(m)).code!;
  const email = `friend${++mobiles}@example.test`;
  expect(await submit(c, first, "Ng", email, nextMobile())).toBe("stored");
  return (await one<{ id: string }>("select id from public.referral_invites where email = $1", [email])).id;
}
const step = async (id: string, s: string, number: string | null = null, joinedOn: string | null = null) =>
  (await one<{ r: { result: string } }>("select public.admin_referral_invite_step($1, $2, $3, $4, 'AHP sync') as r", [id, s, number, joinedOn])).r.result;
const referralSum = async (m: Member) =>
  (await one<{ s: number }>("select coalesce(sum(amount), 0)::int as s from public.points_ledger where member_id = $1 and source_type in ('referral', 'referral_undo')", [m.id])).s;
const today = async () => (await one<{ d: string }>("select (now() at time zone 'Australia/Melbourne')::date::text as d")).d;
// Every page of the sync's pull, oldest first, following the cursor.
async function pullAll(state: string, limit = 200) {
  const all: Record<string, unknown>[] = [];
  let after: string | null = null;
  for (;;) {
    const page = (await one<{ r: Record<string, unknown>[] }>("select public.admin_referral_invites($1, $2, $3::uuid) as r", [state, limit, after])).r;
    all.push(...page);
    if (page.length < limit) return all;
    after = page[page.length - 1]!.id as string;
  }
}
const daysFrom = async (base: string, days: number) => (await one<{ d: string }>("select ($1::date + $2::int)::text as d", [base, days])).d;

beforeAll(async () => {
  db = (await migratedDb()).db;
  await db.exec("update public.settings set points_start_date = '2026-12-01'");
}, 120_000);
beforeEach(async () => { await cardOn(true); });

describe("member codes and the friend's form", () => {
  it("no code and no invite while the card is off", async () => {
    const m = await member();
    await cardOn(true);
    const c = (await code(m)).code!;
    await cardOn(false);
    const before = (await one<{ c: number }>("select count(*)::int as c from public.referral_invites")).c;
    expect(await code(await member())).toEqual({ result: "off" });
    expect(await submit(c, "Alex", "Ng", "off@example.test", "+61412000001")).toBe("off");
    expect(await target(c)).toBeNull();
    expect((await one<{ c: number }>("select count(*)::int as c from public.referral_invites")).c).toBe(before);
  });

  it("a member gets one code that stays the same", async () => {
    const a = await member(), b = await member();
    const first = await code(a);
    expect(first.result).toBe("ok");
    expect(first.code).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
    expect((await code(a)).code).toBe(first.code);
    expect((await code(b)).code).not.toBe(first.code);
    expect(await target(first.code!)).toEqual({ firstName: "Sam" });
    expect(await target("ZZZZZZZZ")).toBeNull();
  });

  // Review, 18 Dec: a member with no first name still gets a working link; a member who isn't active gets none.
  it("a link works without the member's first name, and not for a member who left", async () => {
    const a = await member(), b = await member();
    const ca = (await code(a)).code!, cb = (await code(b)).code!;
    await db.query("update public.members set first_name = null where id = $1", [a.id]);
    expect(await target(ca)).toEqual({ firstName: null });
    await db.query("update public.members set status = 'inactive' where id = $1", [b.id]);
    expect(await target(cb)).toBeNull();
    expect(await submit(cb, "Alex", "Ng", "left@example.test", "+61412666001")).toBe("unknown");
  });

  it("a member who isn't linked gets no code", async () => {
    const auth = (await one<{ id: string }>("insert into auth.users (id) values (gen_random_uuid()) returning id")).id;
    expect(await as("authenticated", auth, async () => (await one<{ r: unknown }>("select public.my_referral_code() as r")).r))
      .toEqual({ result: "not_linked" });
  });

  it("a friend's invite is stored against the referrer", async () => {
    const m = await member();
    const c = (await code(m)).code!;
    expect(await submit(c, "  Alex ", "Ng", " Alex@Example.COM ", "+61412345678")).toBe("stored");
    const row = await one<{ email: string; state: string; first_name: string; days: number; consent: boolean }>(
      `select email, state, first_name, extract(day from expires_at - created_at)::int as days, consent_at is not null as consent
       from public.referral_invites where member_id = $1`, [m.id]);
    expect(row).toEqual({ email: "alex@example.com", state: "new", first_name: "Alex", days: 60, consent: true });
    expect(await mine(m)).toEqual([expect.objectContaining({ firstName: "Alex", status: "invited", points: null })]);
  });

  it("the first invite for an email or mobile stands", async () => {
    const a = await member(), b = await member();
    const ca = (await code(a)).code!, cb = (await code(b)).code!;
    expect(await submit(ca, "Jo", "Lee", "jo.dup@example.test", "+61412999001")).toBe("stored");
    expect(await submit(cb, "Jo", "Lee", "JO.DUP@example.test", "+61412999002")).toBe("duplicate");
    expect(await submit(cb, "Jo", "Lee", "other.dup@example.test", "+61412999001")).toBe("duplicate");
    expect((await one<{ c: number }>(
      "select count(*)::int as c from public.referral_invites where email like '%dup@example.test' or mobile like '+61412999%'")).c).toBe(1);
  });

  it("a member can't invite themselves", async () => {
    const m = await member();
    const c = (await code(m)).code!;
    expect(await submit(c, "Sam", "Self", m.email.toUpperCase(), "+61412888001")).toBe("self");
    expect((await one<{ state: string }>("select state from public.referral_invites where member_id = $1", [m.id])).state).toBe("not_new");
    expect(await mine(m)).toEqual([expect.objectContaining({ status: "invited" })]);
  });

  it("bad input is refused", async () => {
    const c = (await code(await member())).code!;
    expect(await submit(c, "4lex", "Ng", "bad1@example.test", "+61412777001")).toBe("invalid");
    expect(await submit(c, "A".repeat(41), "Ng", "bad2@example.test", "+61412777002")).toBe("invalid");
    expect(await submit(c, "Alex", "Ng", "bad3@example.test", "0412777003")).toBe("invalid");
    expect(await submit(c, "Alex", "Ng", "not-an-email", "+61412777004")).toBe("invalid");
    expect(await submit("ZZZZZZZZ", "Alex", "Ng", "bad5@example.test", "+61412777005")).toBe("unknown");
  });

  it("members never see other members' invites or codes", async () => {
    const m = await member();
    await expect(as("authenticated", m.auth, () => db.query("select * from public.referral_invites"))).rejects.toThrow(/permission denied/);
    await expect(as("authenticated", m.auth, () => db.query("select * from public.referral_codes"))).rejects.toThrow(/permission denied/);
  });

  it("anon and members can't call the friend form, the sync or the staff functions", async () => {
    const m = await member();
    for (const sql of [
      "select public.submit_referral_invite('AAAAAAAA', 'A', 'B', 'a@example.test', '+61412000000')",
      "select public.referral_invite_target('AAAAAAAA')",
      "select public.admin_referral_invites('new', 10, null)",
      "select public.admin_referral_invite_step(gen_random_uuid(), 'not_new', null, null, 'x')",
      "select public.admin_referral_rewards('due', 10)",
      "select public.admin_referral_reward_step(gen_random_uuid(), 'payout_given', 'x')",
      "select public.close_expired_referral_invites()",
    ]) {
      await expect(as("anon", null, () => db.query(sql))).rejects.toThrow(/permission denied/);
      await expect(as("authenticated", m.auth, () => db.query(sql))).rejects.toThrow(/permission denied/);
    }
  });

  it("the migration refuses to drop v1's referrals if anyone used them", async () => {
    const sql = fs.readFileSync("supabase/migrations/20261217020000_bring_a_friend_v2.sql", "utf8");
    const guard = sql.indexOf("if exists (select 1 from public.referrals) then");
    expect(guard).toBeGreaterThan(-1);
    expect(guard).toBeLessThan(sql.indexOf("drop table public.referrals"));
  });

  it("v1's name-only referrals are gone", async () => {
    expect((await one<{ t: string | null }>("select to_regclass('public.referrals')::text as t")).t).toBeNull();
    expect((await one<{ c: number }>("select count(*)::int as c from pg_proc where proname in ('refer_friend', 'my_referrals', 'admin_referral_step')")).c).toBe(0);
  });
});

describe("the sync's steps and the +200", () => {
  // Nash, 18 Dec: a paid trial or a membership counts ("session and 200 for both. as long as the friend pays for the
  // trial"); the +200 and the free session land the day the friend starts ("Same day as the session").
  it("a new friend becomes a lead, signs up, and the member gets +200 that day", async () => {
    const m = await member();
    const id = await invite(m);
    const t = await today();
    expect(await step(id, "lead_created")).toBe("done");
    expect(await step(id, "joined", "ANON-NEW1", t)).toBe("done");
    expect(await referralSum(m)).toBe(200);
    expect((await rows<{ points: number }>("select points from public.ledger_points($1::date, $1::date, true, false, $2)", [t, m.id]))[0]?.points).toBe(200);
    expect(await mine(m)).toEqual([expect.objectContaining({ status: "paid", points: 200 })]);
    const row = await one("select email, mobile, first_name, last_name from public.referral_invites where id = $1", [id]);
    expect(row).toEqual({ email: null, mobile: null, first_name: "Alex", last_name: null });
  });

  it("the sync pulls new invites with what it needs to make a lead", async () => {
    const m = await member();
    const id = await invite(m, "Robin");
    expect((await pullAll("new")).find((r) => r.id === id)).toEqual(expect.objectContaining({
      referrerNumber: m.number, firstName: "Robin", lastName: "Ng", state: "new",
      email: expect.stringMatching(/@example\.test$/), mobile: expect.stringMatching(/^\+614\d{8}$/),
    }));
  });

  it("the pull is oldest first and pages on, so old leads are never lost", async () => {
    const m = await member();
    const ids = [await invite(m), await invite(m), await invite(m)];
    await db.query("update public.referral_invites set created_at = now() - interval '1 day' * (array_position($1::uuid[], id)) where id = any($1::uuid[])", [ids.slice().reverse()]);
    for (const id of ids) await step(id, "lead_created");
    const seen = (await pullAll("lead_created", 2)).map((r) => r.id).filter((id) => ids.includes(id as string));
    expect(seen).toEqual(ids);
  });

  it("a repeated join pays once", async () => {
    const m = await member();
    const id = await invite(m);
    await step(id, "lead_created");
    expect(await step(id, "joined", "ANON-NEW5", await today())).toBe("done");
    expect(await step(id, "joined", "anon-new5", await today())).toBe("already");
    expect(await step(id, "joined", "ANON-OTHER", await today())).toBe("wrong_state");
    expect(await step(id, "lead_created")).toBe("wrong_state");
    expect(await referralSum(m)).toBe(200);
  });

  it("a friend who wasn't new never pays and still looks invited", async () => {
    const m = await member();
    const id = await invite(m);
    expect(await step(id, "not_new")).toBe("done");
    expect(await step(id, "joined", "ANON-NEW3", await today())).toBe("wrong_state");
    expect(await mine(m)).toEqual([expect.objectContaining({ status: "invited", points: null })]);
  });

  it("one referrer per new member, and never the member's own number", async () => {
    const a = await member(), b = await member();
    const first = await invite(a), second = await invite(b);
    await step(first, "lead_created");
    await step(second, "lead_created");
    expect(await step(first, "joined", "ANON-NEW6", await today())).toBe("done");
    expect(await step(second, "joined", "anon-new6", await today())).toBe("taken");
    expect(await step(second, "joined", b.number, await today())).toBe("invalid");
  });

  it("the 60-day edge", async () => {
    const m = await member();
    const onEdge = await invite(m), late = await invite(m);
    await db.query("update public.referral_invites set created_at = created_at - interval '60 days', expires_at = expires_at - interval '60 days' where id in ($1, $2)", [onEdge, late]);
    const expiry = (await one<{ d: string }>("select (expires_at at time zone 'Australia/Melbourne')::date::text as d from public.referral_invites where id = $1", [onEdge])).d;
    await step(onEdge, "lead_created");
    await step(late, "lead_created");
    expect(await step(onEdge, "joined", "ANON-NEW7", expiry)).toBe("done");
    expect(await step(late, "joined", "ANON-NEW8", await daysFrom(expiry, 1))).toBe("expired");
  });

  it("a join from before the scan is refused", async () => {
    const id = await invite(await member());
    await step(id, "lead_created");
    expect(await step(id, "joined", "ANON-OLD1", await daysFrom(await today(), -1))).toBe("invalid");
    expect(await step(id, "joined", "ANON-OLD1", "2019-01-01")).toBe("invalid");
  });

  it("bad steps and unknown invites are refused", async () => {
    const id = await invite(await member());
    await step(id, "lead_created");
    expect(await step(id, "joined")).toBe("invalid");
    expect(await step(id, "joined", "ANON-NEW9", null)).toBe("invalid");
    for (const s of ["paid", "confirmed", "cancelled"]) expect(await step(id, s)).toBe("invalid");
    expect(await step("00000000-0000-0000-0000-000000000000", "not_new")).toBe("not_found");
  });
});

describe("expiry and the staff's reward list", () => {
  it("invites close the day after their last day and lose the friend's details", async () => {
    const m = await member();
    const lastDayToday = await invite(m), lastDayYesterday = await invite(m);
    const midnight = "((now() at time zone 'Australia/Melbourne')::date::timestamp at time zone 'Australia/Melbourne')";
    await db.query(`update public.referral_invites set created_at = ${midnight} - interval '60 days', expires_at = ${midnight} where id = $1`, [lastDayToday]);
    await db.query(`update public.referral_invites set created_at = ${midnight} - interval '61 days', expires_at = ${midnight} - interval '1 second' where id = $1`, [lastDayYesterday]);
    expect((await one<{ c: number }>("select public.close_expired_referral_invites() as c")).c).toBeGreaterThanOrEqual(1);
    expect(await one("select state, email, mobile, last_name from public.referral_invites where id = $1", [lastDayYesterday]))
      .toEqual({ state: "closed", email: null, mobile: null, last_name: null });
    expect((await one<{ state: string }>("select state from public.referral_invites where id = $1", [lastDayToday])).state).toBe("new");
    expect(await mine(m)).toEqual(expect.arrayContaining([expect.objectContaining({ id: lastDayYesterday, status: "closed" })]));
    expect((await one<{ c: number }>("select public.close_expired_referral_invites() as c")).c).toBe(0);
  });

  const due = async () => (await one<{ r: { id: string; memberNumber: string; friendFirstName: string; points: number }[] }>("select public.admin_referral_rewards('due', 200) as r")).r;
  const reward = async (i: string, s: string) => (await one<{ r: { result: string } }>("select public.admin_referral_reward_step($1, $2, 'Evan') as r", [i, s])).r.result;

  it("the free session is due the day the friend signs up; staff mark it given, and can undo it", async () => {
    const m = await member();
    const id = await invite(m), notYet = await invite(m);
    await step(id, "lead_created");
    await step(id, "joined", "ANON-NEW10", await today());
    expect((await due()).find((r) => r.id === id)).toEqual(expect.objectContaining({ memberNumber: m.number, friendFirstName: "Alex", points: 200 }));
    expect(await reward(id, "payout_given")).toBe("done");
    expect(await reward(id, "payout_given")).toBe("already");
    expect((await due()).find((r) => r.id === id)).toBeUndefined();
    expect(await reward(id, "undo_payout")).toBe("done");
    expect((await due()).find((r) => r.id === id)).toBeDefined();
    expect(await reward(notYet, "payout_given")).toBe("not_joined");
    expect(await reward(id, "dismiss")).toBe("invalid");
    expect(await referralSum(m)).toBe(200);
  });

  it("staff take the points back when the friend cancels and is refunded", async () => {
    const m = await member();
    const id = await invite(m);
    await step(id, "lead_created");
    await step(id, "joined", "ANON-NEW11", await today());
    expect(await reward(id, "take_back")).toBe("done");
    expect(await reward(id, "take_back")).toBe("already");
    expect(await referralSum(m)).toBe(0);
    expect((await one<{ s: number }>("select coalesce(sum(amount), 0)::int as s from public.points_ledger where member_id = $1", [m.id])).s).toBe(0);
    expect((await due()).find((r) => r.id === id)).toBeUndefined();
    expect(await mine(m)).toEqual([expect.objectContaining({ status: "closed", points: null })]);
    expect(await reward(id, "payout_given")).toBe("not_joined");
  });
});
