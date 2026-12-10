// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb } from "../../../scripts/pglite-db.mjs";
import { grantsDifferences, grantsReportSchema, type GrantsReport } from "./grants";
import { KNOWN_LEDGER_SOURCES } from "./known-sources";

// Security Watch Part A: the database side against the real migrations, in PGlite (real
// Postgres in WASM, in memory): rights (design test 1), no raw address (2), the prune (3),
// each aggregate and the prize check (8), the grants report (9), the flood caps and
// per-kind answer (Jimmy's review H1), views and function flags (M1, L4), a malformed
// week_bonus source id (L2), and no forbidden column in any signals answer.
// Synthetic data only: ANON member numbers, example.test emails, documentation addresses.

let db: PGlite;
const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rows<T>(sql, params))[0]!;
async function asRole<T>(role: string, fn: () => Promise<T>): Promise<T> {
  await db.exec(`set role ${role};`);
  try { return await fn(); } finally { await db.exec("reset role;"); }
}
const errorOf = async (fn: () => Promise<unknown>) => { try { await fn(); return ""; } catch (e) { return e instanceof Error ? e.message : String(e); } };
const record = (kind: string, subject: string | null, user: string | null, ip: string | null, country: string | null, detail: string | null, counts: number[] | null = null) =>
  asRole("service_role", () => one("select public.record_security_event($1, $2, $3, $4, $5, $6, $7)", [kind, subject, user, ip, country, detail, counts]));
type Signals = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const signals = async (since = "now() - interval '2 hours'", perKind = 125): Promise<Signals> =>
  (await asRole("service_role", () => one<{ r: Signals }>(`select public.security_signals(${since}, $1, $2) as r`, [[...KNOWN_LEDGER_SOURCES], perKind]))).r;
const grantsReport = async () => grantsReportSchema.parse((await asRole("service_role", () => one<{ r: unknown }>("select public.security_grants_report() as r"))).r);
const count = async (sql: string) => (await one<{ n: number }>(`select count(*)::int as n from ${sql}`)).n;
// jsonb orders keys its own way: compare with keys sorted.
const canon = (v: unknown) => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

beforeAll(async () => { db = (await migratedDb()).db; }, 120_000);

describe("Rewards sign-in count", () => {
  const sql = "select public.rewards_signed_in_count() as count";

  it("counts only confirmed accounts with a completed sign-in", async () => {
    const count = async () => Number((await asRole("service_role", () => one<{ count: string }>(sql))).count);
    await db.exec("begin");
    try {
      const before = await count();
      await db.exec(`
        insert into auth.users (id, email_confirmed_at, last_sign_in_at) values
          (gen_random_uuid(), null, null),
          (gen_random_uuid(), now(), null),
          (gen_random_uuid(), null, now()),
          (gen_random_uuid(), now(), now()),
          (gen_random_uuid(), now(), now());
      `);
      expect(await count()).toBe(before + 2);
    } finally {
      await db.exec("rollback");
    }
  });

  it.each(["anon", "authenticated"])("keeps the count private from %s", async (role) => {
    expect(await errorOf(() => asRole(role, () => rows(sql)))).toMatch(/permission denied/);
  });
});

describe("rights (design test 1)", () => {
  for (const role of ["anon", "authenticated"]) {
    it(`${role} can neither touch the tables nor run any security function`, async () => {
      for (const sql of ["select * from public.security_events", "select * from public.security_event_drops",
        "insert into public.security_events (kind) values ('cron_401')",
        "select public.record_security_event('cron_401', null, null, null, null, null, null)",
        "select public.security_signals(now(), '{}', 1)", "select public.security_grants_report()", "select public.security_try_date('2026-01-01')"]) {
        expect(await errorOf(() => asRole(role, () => rows(sql))), `${role}: ${sql}`).toMatch(/permission denied/);
      }
    });
  }
  it("even service_role can't touch the tables directly, only through the functions", async () => {
    expect(await errorOf(() => asRole("service_role", () => rows("select * from public.security_events")))).toMatch(/permission denied/);
    expect(await errorOf(() => asRole("service_role", () => rows("select * from public.security_event_drops")))).toMatch(/permission denied/);
    await record("cron_401", null, null, "0123456789ab", "AU", null);
    expect(await count("public.security_events")).toBe(1);
  });
});

describe("no raw address, email or free text can be stored (design test 2)", () => {
  const cases: [string, unknown[], RegExp][] = [
    ["a raw IPv4 address as ip_hash", ["admin_401", null, null, "203.0.113.7", null, null], /security_events_ip_hash_check/],
    ["a raw IPv6 address as ip_hash", ["admin_401", null, null, "2001:db8::1", null, null], /security_events_ip_hash_check/],
    ["an email as subject", ["code_wrong", "anon0001@example.test", null, null, null, null], /security_events_subject_check/],
    ["free text as detail", ["claim_refused", null, null, null, null, "Not linked yet!"], /security_events_detail_check/],
    ["an unknown kind", ["password_wrong", null, null, null, null, null], /security_events_kind_check/],
    ["a full country name", ["code_ok", null, null, null, "Australia", null], /security_events_country_check/],
  ];
  for (const [label, args, error] of cases) {
    it(`refuses ${label}`, async () => {
      expect(await errorOf(() => record(...(args as Parameters<typeof record>)))).toMatch(error);
    });
  }
  it("takes counts on cron_run only", async () => {
    expect(await errorOf(() => record("admin_401", null, null, null, null, null, [1, 2, 3]))).toMatch(/security_events_counts_check/);
  });
});

describe("prune (design test 3): over 30 days goes, at most 500 per insert", () => {
  it("removes the old rows in bounded steps and keeps the newer ones", async () => {
    await db.exec("delete from public.security_events");
    await db.exec(`insert into public.security_events (at, kind) select now() - interval '31 days', 'cron_401' from generate_series(1, 600);
                   insert into public.security_events (at, kind) values (now() - interval '29 days', 'admin_401');`);
    await record("cron_run", null, null, null, null, "ok", [0, 0, 0]);
    expect(await count("public.security_events where at < now() - interval '30 days'")).toBe(100);
    await record("cron_run", null, null, null, null, "ok", [0, 0, 0]);
    expect(await count("public.security_events where at < now() - interval '30 days'")).toBe(0);
    expect(await count("public.security_events where kind = 'admin_401'")).toBe(1);
    await db.exec("delete from public.security_events");
  });
});

describe("flood caps (review H1)", () => {
  it("stores 10 a minute from one source and counts the rest as dropped; another source still gets through", async () => {
    await db.exec("delete from public.security_events; delete from public.security_event_drops;");
    for (let i = 0; i < 13; i += 1) await record("admin_401", null, null, "aaaaaaaaaaaa", null, "admin");
    await record("admin_401", null, null, "bbbbbbbbbbbb", null, "admin");
    expect(await count("public.security_events where ip_hash = 'aaaaaaaaaaaa'")).toBe(10);
    expect(await count("public.security_events where ip_hash = 'bbbbbbbbbbbb'")).toBe(1);
    expect((await one<{ n: number }>("select sum(count)::int as n from public.security_event_drops where kind = 'admin_401'")).n).toBe(3);
  });
  it("caps a kind by the hour (300 for refusals, 1,000 for sign-ins); member kinds and the prize run are never capped by the hour", async () => {
    await db.exec("delete from public.security_events; delete from public.security_event_drops;");
    await db.exec(`insert into public.security_events (at, kind, ip_hash) select now() - interval '30 minutes', 'webhook_bad_signature', lpad(to_hex(g), 12, '0') from generate_series(1, 300) g;
                   insert into public.security_events (at, kind, ip_hash) select now() - interval '30 minutes', 'code_wrong', lpad(to_hex(g), 12, '0') from generate_series(1, 999) g;
                   insert into public.security_events (at, kind) select now() - interval '30 minutes', 'claim_refused' from generate_series(1, 2000);`);
    await record("webhook_bad_signature", null, null, "cccccccccccc", null, null);
    await record("code_wrong", "e:0123456789ab", null, "cccccccccccc", null, null);
    await record("code_wrong", "e:0123456789ab", null, "dddddddddddd", null, null);
    await record("claim_refused", "u:0123456789ab", null, "cccccccccccc", null, "not_linked");
    expect(await count("public.security_events where kind = 'webhook_bad_signature'")).toBe(300);
    expect(await count("public.security_events where kind = 'code_wrong'")).toBe(1000);
    expect(await count("public.security_events where kind = 'claim_refused'")).toBe(2001);
    expect(canon(await rows("select kind, count from public.security_event_drops order by kind")))
      .toBe(canon([{ kind: "code_wrong", count: 1 }, { kind: "webhook_bad_signature", count: 1 }]));
  });
  it("answers the newest of each kind, so a flood of one kind can't push out another, and says truncated", async () => {
    await db.exec("delete from public.security_events; delete from public.security_event_drops;");
    await db.exec(`insert into public.security_events (at, kind, ip_hash) select now() - interval '50 minutes' + g * interval '1 second', 'admin_401', 'aaaaaaaaaaaa' from generate_series(1, 130) g;
                   insert into public.security_events (at, kind, subject) values (now() - interval '55 minutes', 'code_wrong', 'e:0123456789ab');
                   insert into public.security_event_drops (kind, hour, count) values ('admin_401', date_trunc('hour', now()), 40);`);
    const s = await signals("now() - interval '2 hours'", 125);
    expect(s.events.filter((e: Signals) => e.kind === "admin_401")).toHaveLength(125);
    expect(s.events.filter((e: Signals) => e.kind === "code_wrong")).toHaveLength(1);
    expect(s.truncated).toBe(true);
    expect(canon(s.kindCounts)).toBe(canon([{ kind: "admin_401", stored: 130, dropped: 40 }, { kind: "code_wrong", stored: 1, dropped: 0 }]));
    // The oldest five admin_401 rows are the ones left out.
    const kept = s.events.filter((e: Signals) => e.kind === "admin_401").map((e: Signals) => Date.parse(e.at));
    expect(Math.min(...kept)).toBeGreaterThan(Date.parse((await one<{ t: string }>("select (now() - interval '50 minutes' + interval '5 seconds')::text as t")).t));
    expect(s.nullHashRows).toBe(1);
    expect(await errorOf(() => signals("now() - interval '1 hour'", 126))).toMatch(/invalid security_signals arguments/);
    expect(await errorOf(() => signals("now() - interval '49 hours'"))).toMatch(/invalid security_signals arguments/);
    await db.exec("delete from public.security_events; delete from public.security_event_drops;");
  });
});

describe("the aggregates (design test 8)", () => {
  let season: { id: string; w1: string; w2: string; w3: string; pre: string };
  const uids = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", "33333333-3333-4333-8333-333333333333", "44444444-4444-4444-8444-444444444444"];
  const unlinkedUid = "55555555-5555-4555-8555-555555555555";
  const m: string[] = [];
  const ledger = (member: string, amount: number, source: string, id: string, at = "now()") => db.query(
    `insert into public.points_ledger (member_id, amount, reason, source_type, source_id, created_at) values ($1, $2, 'SECRETREASON', $3, $4, ${at})`, [member, amount, source, id]);

  beforeAll(async () => {
    await db.exec("update public.seasons set opens_on = current_date - 28, starts_on = current_date - 21, ends_on = current_date + 28");
    season = await one("select id, starts_on::text as w1, (starts_on + 7)::text as w2, (starts_on + 14)::text as w3, (starts_on - 7)::text as pre from public.seasons limit 1");
    for (const [i, uid] of uids.entries()) {
      await db.query("insert into auth.users values ($1)", [uid]);
      m.push((await one<{ id: string }>(`insert into public.members (auth_user_id, email, first_name, status, clubfit_member_id) values ($1, $2, 'SECRETNAME', 'active', $3) returning id`,
        [uid, `anon000${i + 1}@example.test`, `ANON000${i + 1}`])).id);
    }
    await db.query("insert into auth.users values ($1)", [unlinkedUid]);
    await db.query("insert into public.members (auth_user_id, email, status) values ($1, 'anon0005@example.test', 'pending_link')", [unlinkedUid]);
  });

  it("stores a linked account as its member number, an unlinked one as its u: hash", async () => {
    await record("claim_refused", "u:aaaaaaaaaaaa", uids[0]!, null, null, "not_linked");
    await record("claim_refused", "u:bbbbbbbbbbbb", unlinkedUid, null, null, "not_linked");
    expect((await rows<{ subject: string }>("select subject from public.security_events order by id")).map((r) => r.subject)).toEqual(["ANON0001", "u:bbbbbbbbbbbb"]);
  });

  it("point jumps: all sources together, members over the floor only, never by source type", async () => {
    await ledger(m[0]!, 400, "attendance_day", "pj-1");
    await ledger(m[1]!, 200, "attendance_day", "pj-2");
    await ledger(m[2]!, 300, "bonus_mission", "pj-3", "now() - interval '3 hours'");
    await ledger(m[2]!, 300, "bonus_mission", "pj-4", "now() - interval '2 hours'");
    await ledger(m[3]!, -500, "share_reversed", "pj-5");
    const s = await signals();
    expect(s.pointJumps.map((j: Signals) => [j.memberNumber, j.points60m, j.points24h, j.rows24h])).toEqual([["ANON0003", 0, 600, 2], ["ANON0001", 400, 400, 1]]);
    expect(JSON.stringify(s.pointJumps)).not.toMatch(/bonus|source|attendance/i);
  });

  it("unknown ledger sources: totals only, bonus_mission is known", async () => {
    await ledger(m[0]!, 5, "mystery_source", "u-1");
    await ledger(m[0]!, 5, "mystery_source", "u-2");
    expect(canon((await signals()).ledgerSources)).toBe(canon({ unknown: [{ sourceType: "mystery_source", rows24h: 2 }], badSourceIds: 0 }));
  });

  it("claim bursts: the most in any 5 minutes, with refused claims in the last hour", async () => {
    await db.query(`insert into public.share_claims (member_id, week_start, created_at, review_note) values
      ($1, $2, now() - interval '30 minutes', 'SECRETNOTE'), ($1, $3, now() - interval '28 minutes', 'SECRETNOTE')`, [m[0], season.w1, season.w2]);
    await db.query(`insert into public.away_workouts (member_id, local_date, workout, created_at) values
      ($1, current_date - 1, 'run', now() - interval '27 minutes'), ($1, current_date - 2, 'swim', now() - interval '26 minutes'),
      ($2, current_date - 1, 'run', now() - interval '40 minutes'), ($2, current_date - 2, 'run', now() - interval '20 minutes'), ($2, current_date - 3, 'run', now() - interval '5 minutes')`, [m[0], m[1]]);
    expect((await signals()).claimBursts.map((b: Signals) => [b.memberNumber, b.claims5m, b.refused60m])).toEqual([["ANON0001", 4, 1]]);
  });

  it("take-backs: today, the 14-day average, by staff, repeat members; a 'seen' isn't one", async () => {
    const claims = (await rows<{ id: string }>("select id from public.share_claims order by created_at")).map((r) => r.id);
    const audit = (staff: string, target: string, at: string) => db.query(`insert into public.admin_audit (staff_name, action, target_type, target_id, details, created_at)
      values ($1, 'share.reverse', 'share_claim', $2, '{"note": "SECRETDETAIL"}', ${at})`, [staff, target]);
    await audit("Reception One", claims[0]!, "now()");
    await audit("Reception One", claims[1]!, "now()");
    await audit("Coach Two", claims[0]!, "now() - interval '3 days'");
    await audit("Coach Two", claims[1]!, "now() - interval '20 days'");
    await db.query("insert into public.admin_audit (staff_name, action, target_type, target_id) values ('Reception One', 'share.seen', 'share_claim', $1)", [claims[0]]);
    expect(canon((await signals()).takeBacks)).toBe(canon({ today: 2, avg14d: 0.07, byStaffToday: [{ staffName: "Reception One", count: 2 }],
      repeatMembers: [{ memberNumber: "ANON0001", count7d: 3 }] }));
  });

  it("prize runs: the last 3, newest first, with the week_bonus points written just before each", async () => {
    for (let i = 4; i >= 1; i -= 1) await db.query(`insert into public.security_events (at, kind, detail, counts) values (now() - interval '${i} days', 'cron_run', 'ok', '{0,0,0}')`);
    await ledger(m[1]!, 60, "week_bonus", `${m[1]}:${season.pre}`, "now() - interval '1 day' - interval '1 minute'");
    const s = await signals();
    expect(s.cronRuns.map((r: Signals) => r.pointsPaid)).toEqual([60, 0, 0]);
    expect(s.events.some((e: Signals) => e.kind === "cron_run")).toBe(false);
    await db.exec("delete from public.points_ledger where source_type = 'week_bonus'");
  });

  it("prize check: a tie pays every tied winner; a wrong amount, a non-winner, a payment after the award and a pre-season payment are flagged", async () => {
    const award = (week: string) => db.query("insert into public.week_awards (season_id, week_start, awarded_at) values ($1, $2, now() - interval '2 days')", [season.id, week]);
    const winner = (week: string, member: string, rank: number, points: number) => db.query(`insert into public.week_winners (season_id, week_start, member_id, rank, points, sessions, awarded_at)
      values ($1, $2, $3, $4, $5, 3, now() - interval '2 days')`, [season.id, week, member, rank, points]);
    const bonus = (week: string, member: string, amount: number, at = "now() - interval '2 days'") => ledger(member, amount, "week_bonus", `${member}:${week}`, at);
    await award(season.w1); await winner(season.w1, m[0]!, 1, 100); await winner(season.w1, m[1]!, 1, 100); await winner(season.w1, m[2]!, 3, 30);
    await bonus(season.w1, m[0]!, 100); await bonus(season.w1, m[1]!, 100); await bonus(season.w1, m[2]!, 30);
    await award(season.w2); await winner(season.w2, m[0]!, 1, 100);
    await bonus(season.w2, m[0]!, 90); await bonus(season.w2, m[3]!, 60);
    await award(season.w3); await winner(season.w3, m[1]!, 1, 100);
    await bonus(season.w3, m[1]!, 100, "now() - interval '1 day'");
    await bonus(season.pre, m[2]!, 100);
    const pc = Object.fromEntries((await signals()).prizeCheck.map((p: Signals) => [p.weekStart, p]));
    expect(pc[season.w1]).toMatchObject({ ok: true, paid: 230, expected: 230, issues: [] });
    expect(pc[season.w2]).toMatchObject({ ok: false, paid: 150, expected: 100, issues: ["not_a_winner", "amount"] });
    expect(pc[season.w3].ok).toBe(false);
    expect(pc[season.w3].issues).toContain("paid_after_award");
    expect(pc[season.pre].issues).toEqual(expect.arrayContaining(["preseason", "no_award"]));
  });

  it("a malformed week_bonus source id is counted, never a failed answer (review L2)", async () => {
    await ledger(m[0]!, 10, "week_bonus", "not-a-member:2026-13-45");
    await ledger(m[0]!, 10, "week_bonus", "garbage");
    const s = await signals();
    expect(s.ledgerSources.badSourceIds).toBe(2);
    expect(s.prizeCheck.length).toBeGreaterThan(0);
  });

  it("never sends a forbidden column or value, and has exactly the agreed keys", async () => {
    await record("code_wrong", "e:0123456789ab", null, "abcdefabcdef", "AU", null);
    const s = await signals();
    const text = JSON.stringify(s);
    for (const forbidden of ["SECRETREASON", "SECRETDETAIL", "SECRETNOTE", "SECRETNAME", "example.test", "reason", "details", "review_note",
      "email", "203.0.113", "auth_user_id", "source_id", "bonus_mission", "attendance_day"]) expect(text, forbidden).not.toContain(forbidden);
    expect(Object.keys(s).sort()).toEqual(["claimBursts", "couldNot", "cronRuns", "events", "generatedAt", "kindCounts", "ledgerSources",
      "nullHashRows", "pointJumps", "prizeCheck", "since", "takeBacks", "truncated", "until"]);
    expect(canon(s.couldNot)).toBe(canon([{ check: "supabase_direct_sign_in", why: "not_built" }]));
  });
});

describe("the grants report (design test 9, review M1 and L4)", () => {
  let before: GrantsReport;
  beforeAll(async () => { before = await grantsReport(); });
  it("holds names only and lists every table with RLS on", () => {
    expect(JSON.stringify(before)).not.toMatch(/SECRET|example\.test|ANON000/);
    expect(before.tables.filter((t) => t.kind === "table").every((t) => t.rls)).toBe(true);
  });
  it("names an added grant, a removed policy, RLS off and a function made runnable by anon", async () => {
    const policy = await one<{ policyname: string; tablename: string }>("select policyname, tablename from pg_policies where schemaname = 'public' order by tablename, policyname limit 1");
    await db.exec(`grant select on public.members to anon;
      drop policy "${policy.policyname}" on public.${policy.tablename};
      alter table public.points_ledger disable row level security;
      grant execute on function public.security_signals(timestamptz, text[], int) to anon;`);
    const kinds = grantsDifferences(before, await grantsReport()).map((d) => `${d.kind}:${d.name}${d.role ? `|${d.role}|${d.privilege}` : ""}`).sort();
    expect(kinds).toEqual([
      "grant_added:members|anon|select",
      "grant_added:public.security_signals(timestamp with time zone,text[],integer)|anon|execute",
      `policy_removed:${before.policies.find((p) => p.startsWith(`${policy.tablename}|${policy.policyname}|`))}`,
      "rls_off:points_ledger",
    ].sort());
  });
  it("sees a view over members without security_invoker, and its anon grant", async () => {
    const start = await grantsReport();
    await db.exec(`create view public.member_view as select clubfit_member_id from public.members;
                   create view public.safe_view with (security_invoker = true) as select clubfit_member_id from public.members;
                   revoke all on public.safe_view from anon, authenticated;
                   grant select on public.member_view to anon;`); // the earlier migrations keep new objects closed by default; this is the slip
    const kinds = grantsDifferences(start, await grantsReport()).map((d) => `${d.kind}:${d.name}${d.role ? `|${d.role}|${d.privilege}` : ""}`);
    expect(kinds).toContain("view_not_invoker:member_view");
    expect(kinds).not.toContain("view_not_invoker:safe_view");
    expect(kinds).toContain("grant_added:member_view|anon|select");
  });
  it("sees a definer turned invoker and a dropped search_path", async () => {
    const start = await grantsReport();
    await db.exec("alter function public.security_signals(timestamptz, text[], int) security invoker; alter function public.security_signals(timestamptz, text[], int) reset search_path;");
    // (The view from the test before is still there, and is always named.)
    expect(grantsDifferences(start, await grantsReport()).filter((d) => d.kind !== "view_not_invoker")).toEqual([{ kind: "function_changed", name: "public.security_signals(timestamp with time zone,text[],integer)",
      expected: 'definer|search_path=""', live: "invoker|" }]);
  });
});
