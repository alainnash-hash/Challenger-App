// @vitest-environment node
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb } from "../../../scripts/pglite-db.mjs";

// Migration 20261210040000 (Nash, 10 Dec: "i want it to be automatic they scan and get in"; "just switch to default
// show and they can hide"): members who signed in but were never joined (the QR's join ran before the link) join the
// running season once, and everyone in it goes on the board. Run again here on synthetic members (example.test
// emails, ANON member numbers), after the migrations, as it ran on the live data.
let db: PGlite;
const one = async <T,>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows[0]!;
const sql = readFileSync("supabase/migrations/20261210040000_join_and_board_by_default.sql", "utf8");

let n = 0;
async function member(opts: { signedIn?: boolean; onBoard?: boolean; cls?: string; current?: boolean } = {}) {
  n += 1;
  const auth = opts.signedIn === false ? null : (await one<{ id: string }>("insert into auth.users (id) values (gen_random_uuid()) returning id")).id;
  return (await one<{ id: string }>(
    `insert into public.members (auth_user_id, clubfit_member_id, first_name, email, status, entitlements, show_on_leaderboard)
     values ($1, $2, 'Test', $3, 'active', $4, $5) returning id`,
    [auth, `ANON-JB${n}`, `jb${n}@example.test`, JSON.stringify({ current: opts.current ?? true, member_class: opts.cls ?? "customer" }), opts.onBoard ?? false])).id;
}
const state = async (id: string) => one<{ joined: boolean; board: boolean }>(
  `select exists (select 1 from public.season_members where member_id = $1) as joined,
          (select show_on_leaderboard from public.members where id = $1) as board`, [id]);

beforeAll(async () => {
  db = (await migratedDb()).db;
  const today = (await one<{ d: string }>("select public.gym_today()::text as d")).d;
  await db.exec("delete from public.seasons;");
  await db.query(
    `insert into public.seasons (slug, name, label, starts_on, ends_on, target_sessions, away_per_week, holiday_weeks_max, mission_points, share_points)
     values ('test-jb', 'Test season', 'Test', $1::date - 3, $1::date + 30, 20, 1, 1, 10, 10)`, [today]);
}, 120_000);

describe("scan and you're in: the one-off for members already signed in", () => {
  it("joins signed-in current members and puts everyone in the season on the board; staff, lapsed and app-less members stay out", async () => {
    const signedInNotJoined = await member();
    const joinedHidden = await member();
    await db.query("insert into public.season_members (season_id, member_id) select id, $1 from public.seasons", [joinedHidden]);
    const staff = await member({ cls: "staff" });
    const lapsed = await member({ current: false });
    const neverSignedIn = await member({ signedIn: false });
    await db.exec(sql);
    expect(await state(signedInNotJoined)).toEqual({ joined: true, board: true });
    expect(await state(joinedHidden)).toEqual({ joined: true, board: true });
    expect(await state(staff)).toEqual({ joined: false, board: false });
    expect(await state(lapsed)).toEqual({ joined: false, board: false });
    expect(await state(neverSignedIn)).toEqual({ joined: false, board: false });
    // Running it again changes nothing more.
    await db.exec(sql);
    expect((await one<{ c: number }>("select count(*)::int as c from public.season_members")).c).toBe(2);
  });
});
