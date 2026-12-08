// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb } from "../../../scripts/pglite-db.mjs";

// my_home (migration 20261208100000): Home's 16 reads in one call (live load test, 8 Dec). It runs as the member, so
// row level security still limits every read to their own rows. Against the real migrations in PGlite.
// Synthetic data only: example.test emails, ANON member numbers.

let db: PGlite;
const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rows<T>(sql, params))[0]!;
async function as<T>(role: string, uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('app.uid', '${uid ?? ""}', false); set role ${role};`);
  try { return await fn(); } finally { await db.exec("reset role; select set_config('app.uid', '', false);"); }
}
type Home = Record<string, unknown> & {
  member: { id: string } | null; days: { local_date: string }[]; ledger: { amount: number; source_type: string }[];
  season: { id: string; season_missions: { id: string; week: number }[] } | null; assigned: { completed_at: string | null; workouts: { id: string; title: string; workout_exercises: unknown[] } }[];
  everyone: { id: string; title: string }[]; away: { local_date: string }[]; shares: { week_start: string }[]; holiday: { week_start: string }[];
  completions: { mission_id: string }[]; joined: { season_id: string; singlet_size: string | null }[]; game_plan: { goals: string[] }[];
  workout_start: { workout: string } | null; balance: number; season_points: number; competes: boolean; settings: { timezone: string };
};
const home = (uid: string) => as("authenticated", uid, async () =>
  (await one<{ h: Home }>("select public.my_home('2026-12-01', '2026-12-01T00:00:00Z', array['season_mission','story_share','workout']) as h")).h);

let n = 0;
async function member(memberClass = "customer") {
  n += 1;
  const auth = (await one<{ id: string }>("insert into auth.users (id) values (gen_random_uuid()) returning id")).id;
  const id = (await one<{ id: string }>(
    `insert into public.members (auth_user_id, clubfit_member_id, first_name, email, status, entitlements)
     values ($1, $2, 'Sam', $3, 'active', $4) returning id`,
    [auth, `ANON-H${n}`, `home${n}@example.test`, JSON.stringify({ current: true, member_class: memberClass })])).id;
  return { id, auth };
}
let a: { id: string; auth: string }, b: { id: string; auth: string };
let season: string, mission: string, assigned: string, archived: string, everyone: string;

beforeAll(async () => {
  db = (await migratedDb()).db;
  a = await member("staff");
  b = await member();
  season = (await one<{ id: string }>(
    `insert into public.seasons (slug, name, label, starts_on, ends_on, target_sessions, away_per_week, holiday_weeks_max, mission_points, share_points, bonus_points)
     values ('test-home', 'Test season', 'Test', '2026-12-07', '2027-01-17', 20, 1, 1, 10, 10, '{100,60,30}') returning id`)).id;
  mission = (await one<{ id: string }>(
    "insert into public.season_missions (season_id, week, title, body, place, unlocks_on) values ($1, 1, 'Week one', 'Do it', 'app', '2026-12-07') returning id", [season])).id;
  for (const [m, day] of [[a, "2026-12-07"], [a, "2026-12-08"], [b, "2026-12-08"]] as const) {
    await db.query("insert into public.attendance_days (member_id, local_date, kinds, seq) values ($1, $2, '{gym}', 1)", [m.id, day]);
  }
  for (const [m, amount, source, at] of [[a, 50, "season_mission", "2026-12-08T01:00:00Z"], [a, 7, "attendance_day", "2026-12-08T01:00:00Z"],
    [a, 20, "workout", "2026-11-20T01:00:00Z"], [b, 99, "season_mission", "2026-12-08T01:00:00Z"]] as const) {
    // A visit's source id carries its day (member:date#n), as the sync writes it.
    const sourceId = source === "attendance_day" ? `${m.id}:2026-12-08#1` : `${source}-${amount}`;
    await db.query("insert into public.points_ledger (member_id, amount, reason, source_type, source_id, created_at) values ($1, $2, 'Test', $3, $4, $5)", [m.id, amount, source, sourceId, at]);
  }
  for (const m of [a, b]) {
    await db.query("insert into public.season_members (season_id, member_id) values ($1, $2)", [season, m.id]);
    await db.query("insert into public.away_workouts (member_id, local_date, workout) values ($1, '2026-12-06', 'run')", [m.id]);
    await db.query("insert into public.share_claims (member_id, week_start) values ($1, '2026-12-07')", [m.id]);
    await db.query("insert into public.holiday_weeks (season_id, member_id, week_start) values ($1, $2, '2026-12-14')", [season, m.id]);
    await db.query("insert into public.mission_completions (member_id, mission_id, completed_on) values ($1, $2, '2026-12-08')", [m.id, mission]);
    await db.query("insert into public.game_plan_goals (member_id, season_id, goals) values ($1, $2, '{one,two,three}')", [m.id, season]);
  }
  await db.query("insert into public.workout_starts (member_id, workout) values ($1, 'swim')", [a.id]);
  const workout = async (title: string, extra = "") => (await one<{ id: string }>(
    `insert into public.workouts (title, coach_name, due_on, points, created_by${extra ? ", " + extra.split("=")[0] : ""})
     values ($1, 'Coach', '2026-12-12', 20, 'test'${extra ? ", " + extra.split("=")[1] : ""}) returning id`, [title])).id;
  assigned = await workout("Assigned to A");
  archived = await workout("Archived", "archived_at=now()");
  everyone = await workout("For everyone", "for_everyone=true");
  await db.query("insert into public.workout_exercises (workout_id, position, name) values ($1, 1, 'Squat'), ($1, 2, 'Row')", [assigned]);
  for (const w of [assigned, archived]) await db.query("insert into public.workout_assignments (workout_id, member_id) values ($1, $2)", [w, a.id]);
  await db.query("insert into public.workout_assignments (workout_id, member_id) values ($1, $2)", [assigned, b.id]);
}, 120_000);

describe("my_home: Home's reads in one call, as the member", () => {
  it("returns the member's own rows and nothing of another member's", async () => {
    const h = await home(a.auth);
    expect(h.member?.id).toBe(a.id);
    expect(h.days.map((d) => d.local_date)).toEqual(["2026-12-08", "2026-12-07"]); // newest first, as before
    // Only the recap sources, only since the cut-off, only theirs.
    expect(h.ledger.map((l) => [l.source_type, l.amount])).toEqual([["season_mission", 50]]);
    expect(h.away).toHaveLength(1);
    expect(h.shares).toHaveLength(1);
    expect(h.holiday).toHaveLength(1);
    expect(h.completions).toEqual([expect.objectContaining({ mission_id: mission })]);
    expect(h.joined).toEqual([{ season_id: season, singlet_size: null }]);
    expect(h.game_plan.map((g) => g.goals)).toEqual([["one", "two", "three"]]);
    expect(h.workout_start?.workout).toBe("swim");
    expect(h.balance).toBe(77);
    expect(h.competes).toBe(false); // staff class
    expect(h.settings.timezone).toBeTruthy();
  });
  it("brings the running season with its missions, and the workouts as the old embedded reads did", async () => {
    const h = await home(a.auth);
    // The first season still running or coming up (the migrations seed the summer one), with its live missions.
    const direct = await as("authenticated", a.auth, async () => {
      const s = await one<{ id: string }>("select id from public.seasons where ends_on >= '2026-12-01' order by starts_on limit 1");
      return { id: s.id, weeks: (await rows<{ week: number }>("select week from public.season_missions where season_id = $1 order by week", [s.id])).map((m) => m.week) };
    });
    expect(h.season?.id).toBe(direct.id);
    expect(h.season?.season_missions.map((m) => m.week).sort((x, y) => x - y)).toEqual(direct.weeks);
    expect(direct.weeks.length).toBeGreaterThan(0);
    // Archived workouts stay hidden (row level security), the member's own come with their exercises.
    expect(h.assigned.map((w) => w.workouts.title)).toEqual(["Assigned to A"]);
    expect(h.assigned[0]!.workouts.workout_exercises).toHaveLength(2);
    // The workouts for everyone (the migrations seed one too), the same as the member reads them directly.
    const direct2 = await as("authenticated", a.auth, async () => (await rows<{ id: string }>("select id from public.workouts where for_everyone")).map((w) => w.id));
    expect(h.everyone.map((w) => w.id).sort()).toEqual(direct2.sort());
    expect(h.everyone.map((w) => w.id)).toContain(everyone);
  });
  it("matches what the same member reads table by table", async () => {
    const h = await home(b.auth);
    const direct = await as("authenticated", b.auth, async () => ({
      days: (await rows("select local_date::text from public.attendance_days order by local_date desc")).length,
      ledger: (await rows("select 1 from public.points_ledger where source_type = any (array['season_mission','story_share','workout']) and created_at >= '2026-12-01'")).length,
      assigned: (await rows("select 1 from public.workout_assignments wa join public.workouts w on w.id = wa.workout_id")).length,
    }));
    expect({ days: h.days.length, ledger: h.ledger.length, assigned: h.assigned.length }).toEqual(direct);
    expect(h.ledger.map((l) => l.amount)).toEqual([99]);
    expect(h.workout_start).toBeNull();
  });
  it("a signed-in person with no member row gets empty lists, not an error", async () => {
    const stranger = (await one<{ id: string }>("insert into auth.users (id) values (gen_random_uuid()) returning id")).id;
    const h = await home(stranger);
    expect(h.member).toBeNull();
    expect(h.days).toEqual([]);
    expect(h.ledger).toEqual([]);
  });
  it("is closed to anyone signed out", async () => {
    await expect(as("anon", null, () => rows("select public.my_home('2026-12-01', now(), '{}')"))).rejects.toThrow(/permission denied/);
  });
});
