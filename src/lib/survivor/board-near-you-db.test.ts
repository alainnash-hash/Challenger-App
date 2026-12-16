// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb } from "../../../scripts/pglite-db.mjs";

// "Near you" on the board (Nash, 15 Dec: "yes on all"): below the top 10, a member further down also sees the two
// places above and the two below their own, so there is someone close to chase. Only members on the board are ever
// shown; a hidden member sees their own place and neighbours but never appears in anyone else's. Against the real
// migrations in PGlite. Synthetic data only.

let db: PGlite;
const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rows<T>(sql, params))[0]!;
let n = 0;
let season: string;
async function member(points: number, shown = true): Promise<{ id: string; auth: string }> {
  n += 1;
  const auth = (await one<{ id: string }>("insert into auth.users (id) values (gen_random_uuid()) returning id")).id;
  const id = (await one<{ id: string }>(
    `insert into public.members (auth_user_id, clubfit_member_id, first_name, email, status, show_on_leaderboard, entitlements)
     values ($1, $2, $3, $4, 'active', $5, $6) returning id`,
    [auth, `ANON-NY${n}`, `P${n}`, `ny${n}@example.test`, shown, JSON.stringify({ current: true, member_class: "customer", plan_kind: "membership" })])).id;
  await db.query("insert into public.season_members (season_id, member_id) values ($1, $2)", [season, id]);
  // A gym visit that day (a public kind), then its points, as the sync would write them.
  if (points > 0) await db.query("insert into public.attendance_days (member_id, local_date, kinds, seq) values ($1, '2020-02-04', '{gym}', 1)", [id]);
  if (points > 0) await db.query(
    "insert into public.points_ledger (member_id, amount, reason, source_type, source_id, created_at) values ($1, $2, 'Test', 'attendance_day', $3, '2020-02-04T20:00:00+11:00')",
    [id, points, `${id}:2020-02-04#1`]);
  return { id, auth };
}
type Row = { rank: number | null; name: string; me: boolean };
const board = (m: { id: string }, week: string | null = null) => rows<Row>(
  "select b.rank, b.name, b.me from public.seasons s, public.board_rows(s, $2, $3) b where s.id = $1", [season, week, m.id]);
const ranks = (list: Row[]) => list.map((row) => (row.me ? `${row.rank}*` : `${row.rank}`));

// Sixteen members on the board, 160 points down to 10 (places 1 to 16).
const players: { id: string; auth: string }[] = [];
beforeAll(async () => {
  db = (await migratedDb()).db;
  season = (await one<{ id: string }>(
    `insert into public.seasons (slug, name, label, starts_on, ends_on, target_sessions, away_per_week, holiday_weeks_max, mission_points, share_points, bonus_points)
     values ('test-near', 'Test season', 'Test', '2020-02-03', '2020-03-01', 2, 1, 1, 10, 10, '{100,60,30}') returning id`)).id;
  for (let place = 1; place <= 16; place++) players.push(await member(170 - place * 10));
}, 120_000);

describe("near you on the board", () => {
  it("14th sees the top 10, then 12th to 16th with themselves in the middle", async () => {
    expect(ranks(await board(players[13]!))).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "12", "13", "14*", "15", "16"]);
  });
  it("this week works the same way", async () => {
    expect(ranks(await board(players[13]!, "2020-02-03"))).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "12", "13", "14*", "15", "16"]);
  });
  it("inside the top 10 nothing is added; 11th sees 12th and 13th below", async () => {
    expect(ranks(await board(players[7]!))).toEqual(["1", "2", "3", "4", "5", "6", "7", "8*", "9", "10"]);
    expect(ranks(await board(players[10]!))).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11*", "12", "13"]);
  });
  it("last place sees the two above and nobody below", async () => {
    expect(ranks(await board(players[15]!))).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "14", "15", "16*"]);
  });
  it("a hidden member sees their own place and neighbours, and never shows in anyone else's", async () => {
    const hidden = await member(35, false); // between 13th (40) and 14th (30): 14th among the shown
    expect(ranks(await board(hidden))).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "12", "13", "14*", "14", "15"]);
    for (const p of [players[12]!, players[13]!, players[14]!]) expect((await board(p)).map((row) => row.name)).not.toContain(`P${n}`);
  });
  it("a member with no points yet gets no neighbours", async () => {
    const fresh = await member(0);
    expect(ranks(await board(fresh))).toEqual(["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "null*"]);
  });
  it("members call it only through the leaderboard functions", async () => {
    const can = async (fn: string, role: string) => (await one<{ ok: boolean }>("select has_function_privilege($1, $2, 'execute') as ok", [role, fn])).ok;
    expect(await can("public.leaderboard_week(date)", "authenticated")).toBe(true);
    expect(await can("public.leaderboard_season()", "authenticated")).toBe(true);
    expect(await can("public.leaderboard_week(date)", "anon")).toBe(false);
    for (const role of ["anon", "authenticated"]) expect(await can("public.board_rows(public.seasons,date,uuid)", role)).toBe(false);
  });
});
