import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { tables as checkedTables } from "../../../scripts/check-rls.mjs";

// Text-level checks on the migration files. They catch omissions at review time;
// they do not prove what the hosted database actually enforces.
const dir = path.resolve(process.cwd(), "supabase/migrations");
const sql = readdirSync(dir).filter((file) => file.endsWith(".sql")).sort()
  .map((file) => readFileSync(path.join(dir, file), "utf8")).join("\n")
  .replace(/--.*$/gm, "").toLowerCase();

const names = (pattern: RegExp) => [...sql.matchAll(pattern)].map((match) => match[1]);
// Tables that exist once every migration has run (a later one may drop a table).
const dropped = new Set(names(/drop table public\.(\w+)/g));
const live = (tables: (string | undefined)[]) => tables.filter((table) => table && !dropped.has(table));
const created = live(names(/create table public\.(\w+)/g));
const grantsTo = (role: string) => [...sql.matchAll(/grant ([^;]+?) on public\.(\w+) to ([^;]+);/g)]
  .filter((match) => (match[3] ?? "").split(",").map((name) => name.trim()).includes(role))
  .map((match) => ({ privileges: match[1] ?? "", table: match[2] ?? "" }));

describe("database migrations", () => {
  it("quote every function body with $$ (a script once turned one into a single $; Jimmy's C1)", () => {
    expect(sql).not.toMatch(/\bas \$(?!\$)/);
    for (const file of readdirSync(dir).filter((name) => name.endsWith(".sql"))) {
      const dollars = readFileSync(path.join(dir, file), "utf8").match(/\$\$/g) ?? [];
      expect(dollars.length % 2, file).toBe(0);
    }
  });
  it("enable row level security on every table they create", () => {
    expect(created.length).toBeGreaterThan(0);
    expect(live(names(/alter table public\.(\w+) enable row level security/g)).sort()).toEqual([...created].sort());
  });
  it("keep the anonymous-access check's table list complete", () => {
    expect([...checkedTables].sort()).toEqual([...created].sort());
  });
  it("grant members SELECT on every table that has a member read policy", () => {
    const policies = live(names(/create policy "[^"]+" on public\.(\w+)\s+for select to authenticated/g));
    const readable = live(grantsTo("authenticated").filter((grant) => /\bselect\b/.test(grant.privileges)).map((grant) => grant.table));
    expect(policies.length).toBeGreaterThan(0);
    // A table can be granted twice (a later migration narrows a table grant to columns).
    expect([...new Set(readable)].sort()).toEqual([...new Set(policies)].sort());
  });
  it("never let any role change or remove ledger rows, or delete from any table", () => {
    const all = [...grantsTo("authenticated"), ...grantsTo("service_role"), ...grantsTo("anon")];
    expect(all.filter((grant) => /\b(delete|truncate|all)\b/.test(grant.privileges))).toEqual([]);
    expect(all.filter((grant) => grant.table === "points_ledger" && /\bupdate\b/.test(grant.privileges))).toEqual([]);
  });
});

// The story-share review migration (the real behaviour is proved against the migration
// in PGlite outside the repo; these catch a text-level slip at review time).
describe("story-share review migration", () => {
  const review = readFileSync(path.join(dir, "20261205180000_share_review.sql"), "utf8").replace(/--.*$/gm, "").toLowerCase();
  const functions = ["admin_share_claims(text, int)", "admin_share_new_count()", "admin_share_review(uuid, text, text, text, uuid)"];
  it("makes each staff function service_role-only, security definer, with an empty search_path", () => {
    for (const signature of functions) {
      expect(review, signature).toContain(`revoke all on function public.${signature} from public, anon, authenticated;`);
      expect(review, signature).toContain(`grant execute on function public.${signature} to service_role;`);
      expect(review, signature).not.toMatch(new RegExp(`grant execute on function public\\.${signature.replace(/[()]/g, "\\$&")} to [^;]*(authenticated|anon|public)`));
    }
    expect(review.match(/security definer set search_path = ''/g)?.length).toBe(functions.length);
  });
  it("keeps members to the columns they could read before (no table-wide select on share_claims)", () => {
    expect(review).toContain("revoke select on public.share_claims from authenticated;");
    expect(review).toContain("grant select (member_id, week_start, created_at) on public.share_claims to authenticated;");
    expect(review).not.toMatch(/grant select on public\.share_claims to authenticated/);
  });
  it("lists share_review among the admin_requests actions, keeping every earlier one", () => {
    const actions = (review.match(/admin_requests_action_check\s+check \(action in \(([^)]*)\)\)/)?.[1] ?? "").match(/'(\w+)'/g) ?? [];
    expect(actions).toEqual(["'link'", "'unlink'", "'hide_post'", "'hide_reply'", "'mission_create'", "'mission_update'", "'mission_archive'",
      "'workout_create'", "'workout_archive'", "'bonus_points'", "'share_review'"]);
  });
  it("adds the review columns with their limits, and starts existing claims as seen", () => {
    expect(review).toContain("review_state text not null default 'new'");
    expect(review).toContain("check (review_state in ('new', 'seen', 'reversed'))");
    expect(review).toContain("char_length(reviewed_by) <= 80");
    expect(review).toContain("char_length(review_note) <= 200");
    expect(review).toContain("add constraint share_claims_id_key unique (id)");
    expect(review).toContain("update public.share_claims set review_state = 'seen';");
  });
  it("reverses through one negative ledger row keyed by the claim id (the ledger's unique key makes it once)", () => {
    expect(review).toContain("'share_reversed', v_claim.id::text");
    expect(review).toContain("'story share removed by staff'");
  });
});

// Recipe shares (the real behaviour is proved against the migrations in PGlite outside the
// repo; these catch a text-level slip at review time).
describe("recipe shares migration", () => {
  const recipes = readFileSync(path.join(dir, "20261205230000_recipe_shares.sql"), "utf8").replace(/\r\n/g, "\n").replace(/--.*$/gm, "").toLowerCase();
  const staffFunctions = ["admin_share_claims(text, int)", "admin_share_new_count()", "admin_share_review(uuid, text, text, text, uuid)"];
  it("keeps the staff functions service_role-only", () => {
    for (const signature of staffFunctions) {
      expect(recipes, signature).toContain(`revoke all on function public.${signature} from public, anon, authenticated;`);
      expect(recipes, signature).toContain(`grant execute on function public.${signature} to service_role;`);
    }
    expect(recipes).not.toMatch(/grant execute on function public\.admin_share[^;]* to [^;]*(authenticated|anon|public)/);
  });
  it("lets only signed-in members claim, and never visitors", () => {
    expect(recipes).toContain("revoke all on function public.claim_recipe_share(text) from public, anon;");
    expect(recipes).toContain("grant execute on function public.claim_recipe_share(text) to authenticated;");
  });
  it("gives members column-level reads only: recipes (slug, title, points, active rows) and their own share's recipe and time", () => {
    expect(recipes).toContain("grant select (slug, title, points) on public.recipes to authenticated;");
    expect(recipes).toContain("grant select (recipe_slug, created_at) on public.recipe_shares to authenticated;");
    expect(recipes).toContain("for select to authenticated using (active)");
    expect(recipes).not.toMatch(/grant select on public\.recipe(s|_shares) to authenticated/);
    expect(recipes).not.toMatch(/grant (insert|update|delete|all)[^;]* on public\.recipe/);
  });
  it("makes once-per-recipe the primary key, with the review columns limited like story shares", () => {
    expect(recipes).toContain("primary key (member_id, recipe_slug)");
    expect(recipes).toContain("recipe_slug text not null references public.recipes");
    expect(recipes).toContain("check (review_state in ('new', 'seen', 'reversed'))");
    expect(recipes).toContain("char_length(reviewed_by) <= 80");
    expect(recipes).toContain("char_length(review_note) <= 200");
    expect(recipes).toContain("points int not null default 10 check (points between 0 and 100)");
  });
  it("adds kind and recipe_title at the END of the review list, keeping the earlier columns in order", () => {
    expect(recipes).toContain("returns table (id uuid, member_number text, week_start date, claimed_at timestamptz, points int,");
    expect(recipes).toContain("review_state text, reviewed_at timestamptz, reviewed_by text, review_note text,\n               kind text, recipe_title text)");
  });
  it("pays through the ledger with its own source type, and reverses with a separate one keyed by the share id", () => {
    expect(recipes).toContain("'shared your fuel the asset recipe', 'recipe_share', v_member::text || ':' || v_recipe.slug");
    expect(recipes).toContain("'recipe_share_reversed'");
    expect(recipes).toContain("'recipe share removed by staff'");
  });
  it("seeds only the first recipe", () => {
    expect(recipes).toContain("insert into public.recipes (slug, title, episode) values ('dubai-choc-cream-of-rice', 'dubai choc cream of rice', 3);");
  });
});

// Community photos (the real behaviour is proved against the migrations in PGlite outside the repo; these
// catch a text-level slip at review time).
describe("community photos migration", () => {
  const photos = readFileSync(path.join(dir, "20261206090000_community_photos.sql"), "utf8").replace(/\r\n/g, "\n").replace(/--.*$/gm, "").toLowerCase();
  const staff = ["admin_photo_delete(uuid, text)", "admin_photo_approve(uuid, text)", "admin_photo_path(uuid)", "photo_purge_hidden(int)", "photo_purge_pending(int)",
    "photo_purge_mark(text[], boolean, text)", "photo_orphans(int)"];
  const members = ["community_post_photo(text, uuid, uuid, text, int, int, int, boolean)", "community_photo_access(uuid)", "community_remove_photo(uuid)"];
  it("makes the bucket private, 1 MB and JPEG only, and gives members and visitors no policy on storage.objects", () => {
    expect(photos).toContain("values ('community-photos', 'community-photos', false, 1048576, array['image/jpeg'])");
    expect(photos).not.toMatch(/(create|alter|drop) policy[^;]*storage\./);
    expect(photos).not.toMatch(/(alter|drop|create)\s+table\s+storage\./);
    expect(photos).not.toMatch(/grant[^;]*on\s+(table\s+)?storage\./);
  });
  it("keeps the staff and queue functions service_role-only", () => {
    for (const signature of staff) {
      expect(photos, signature).toContain(`revoke all on function public.${signature} from public, anon, authenticated;`);
      expect(photos, signature).toContain(`grant execute on function public.${signature} to service_role;`);
    }
    expect(photos).not.toMatch(/grant execute on function public\.(admin_photo|photo_)[^;]* to [^;]*(authenticated|anon|public)/);
  });
  it("lets only signed-in members call the three member functions, never visitors", () => {
    for (const signature of members) {
      expect(photos, signature).toContain(`revoke all on function public.${signature} from public, anon;`);
      expect(photos, signature).toContain(`grant execute on function public.${signature} to authenticated;`);
    }
  });
  it("gives members no direct access to the photo tables, and nothing can update or delete from the queue", () => {
    expect(photos).toContain("revoke all on public.community_photos from public, anon, authenticated;");
    expect(photos).toContain("revoke all on public.storage_purge_queue from public, anon, authenticated;");
    expect(photos).not.toMatch(/create policy[^;]*on public\.(community_photos|storage_purge_queue)/);
    expect(photos).not.toMatch(/grant[^;]*on public\.(community_photos|storage_purge_queue) to[^;]*(authenticated|anon)/);
    expect(photos).not.toMatch(/grant[^;]*(update|delete|insert)[^;]* on public\.(community_photos|storage_purge_queue)/);
  });
  it("queues a photo's two files whenever its row goes, and unlink removes the member's photos", () => {
    expect(photos).toContain("insert into public.storage_purge_queue (path) values (old.path), (old.thumb_path) on conflict (path) do nothing");
    expect(photos).toContain("create trigger community_photos_queue_purge before delete on public.community_photos\n  for each row execute function public.community_photo_queue_purge();");
    expect(photos).toContain("delete from public.community_photos where member_id = p_member_id;");
  });
  it("builds the paths itself, requires the consent tick, and limits photos (3 an hour, 10 a day, 100 live)", () => {
    expect(photos).toContain("v_path := v_member::text || '/' || p_photo_id::text || '.jpg';");
    expect(photos).toContain("if p_confirmed is not true then return jsonb_build_object('result', 'consent_required'); end if;");
    expect(photos).toContain("take_rate_limit('community-photo:' || v_member::text, 3, 3600)");
    expect(photos).toContain("take_rate_limit('community-photo-day:' || v_member::text, 10, 86400)");
    expect(photos).toContain("where member_id = v_member) >= 100 then");
  });
  it("sets the approval switch with three values, defaulting to live-at-once, and the 7-day purge default", () => {
    expect(photos).toContain("photo_approval text not null default 'off'");
    expect(photos).toContain("check (photo_approval in ('off', 'first', 'all'))");
    expect(photos).toContain("photo_purge_hidden(p_days int default 7)");
  });
  it("shows a photo to others only while it is live, and never one on a hidden post", () => {
    expect(photos).toContain("and p.hidden_at is null\n    and (ph.status = 'live' or ph.member_id = public.current_member_id())");
    expect(photos).toContain("on ph.post_id = p.id and (ph.status = 'live' or ph.member_id = v_member)");
  });
});

// The staff rewards routes' migration (the real behaviour is proved in PGlite outside the repo).
describe("admin rewards routes migration", () => {
  const file = "20261206100000_admin_rewards_routes.sql";
  const clean = (name: string) => readFileSync(path.join(dir, name), "utf8").replace(/\r\n/g, "\n").replace(/--.*$/gm, "").toLowerCase();
  const actionsOf = (text: string) => (text.match(/admin_requests_action_check\s+check \(action in \(([^)]*)\)\)/)?.[1] ?? "").match(/'(\w+)'/g)?.map((quoted) => quoted.slice(1, -1)) ?? [];
  const mine = clean(file);
  it("keeps EVERY action the previous list had (a migration that forgets one breaks its requests), and adds reward_given and goal_set", () => {
    const earlier = readdirSync(dir).filter((name) => name.endsWith(".sql") && name < file && actionsOf(clean(name)).length > 0).sort();
    const previous = actionsOf(clean(earlier[earlier.length - 1]!));
    expect(previous.length).toBeGreaterThan(8);
    const now = actionsOf(mine);
    for (const action of previous) expect(now, action).toContain(action);
    expect(now).toEqual(expect.arrayContaining(["reward_given", "goal_set", "share_review", "bonus_points", "photo_delete", "photo_approve"]));
    expect(new Set(now).size).toBe(now.length);
  });
  it("keeps the staff goal read service_role-only", () => {
    expect(mine).toContain("revoke all on function public.admin_community_goal(date) from public, anon, authenticated;");
    expect(mine).toContain("grant execute on function public.admin_community_goal(date) to service_role;");
    expect(mine).not.toMatch(/grant execute on function public\.admin_community_goal[^;]* to [^;]*(authenticated|anon|public)/);
    expect(mine).toContain("security definer set search_path = ''");
  });
  it("adds no table and changes no grant on an existing one", () => {
    expect(mine).not.toMatch(/\bcreate table\b/);
    expect(mine).not.toMatch(/\bgrant\b[^;]* on public\.(?!admin)/);
  });
});

// Staff-ticked challenges, the Bring the Fam bonus and the Game Plan goals (the real behaviour is proved in PGlite
// outside the repo; these catch a text-level slip at review time).
describe("staff challenges migration", () => {
  const file = "20261206110000_staff_challenges.sql";
  const clean = (name: string) => readFileSync(path.join(dir, name), "utf8").replace(/\r\n/g, "\n").replace(/--.*$/gm, "").toLowerCase();
  const actionsOf = (text: string) => (text.match(/admin_requests_action_check\s+check \(action in \(([^)]*)\)\)/)?.[1] ?? "").match(/'(\w+)'/g)?.map((quoted) => quoted.slice(1, -1)) ?? [];
  const staffChallenges = clean(file);
  const staffFunctions = ["admin_challenge_complete(uuid, text, text, text)", "admin_fam_signup_bonus(text, text, text)", "admin_game_plan(text)", "admin_challenge_week(int, text, int)"];
  it("keeps EVERY earlier action (the 15 before it, and whatever the previous list had) and adds challenge_complete and fam_bonus", () => {
    const earlier = readdirSync(dir).filter((name) => name.endsWith(".sql") && name < file && actionsOf(clean(name)).length > 0).sort();
    const previous = actionsOf(clean(earlier[earlier.length - 1]!));
    const now = actionsOf(staffChallenges);
    for (const action of previous) expect(now, action).toContain(action);
    expect(now).toEqual(expect.arrayContaining(["link", "unlink", "hide_post", "hide_reply", "mission_create", "mission_update", "mission_archive", "workout_create", "workout_archive",
      "bonus_points", "share_review", "photo_delete", "photo_approve", "reward_given", "goal_set", "challenge_complete", "fam_bonus"]));
    expect(new Set(now).size).toBe(now.length);
  });
  it("keeps the four staff functions service_role-only", () => {
    for (const signature of staffFunctions) {
      expect(staffChallenges, signature).toContain(`revoke all on function public.${signature} from public, anon, authenticated;`);
      expect(staffChallenges, signature).toContain(`grant execute on function public.${signature} to service_role;`);
    }
    expect(staffChallenges).not.toMatch(/grant execute on function public\.admin_[^;]* to [^;]*(authenticated|anon|public)/);
  });
  it("lets only signed-in members save their goals, never visitors", () => {
    expect(staffChallenges).toContain("revoke all on function public.survivor_set_game_plan(text[]) from public, anon;");
    expect(staffChallenges).toContain("grant execute on function public.survivor_set_game_plan(text[]) to authenticated;");
  });
  it("keeps the goals private: members read only their own row and write nothing directly; no other table or policy touches them", () => {
    expect(staffChallenges).toContain("revoke all on public.game_plan_goals from public, anon, authenticated;");
    expect(staffChallenges).toContain("for select to authenticated using (member_id = (select public.current_member_id()))");
    expect(staffChallenges).toContain("grant select on public.game_plan_goals to authenticated;");
    expect(staffChallenges).not.toMatch(/grant[^;]*(insert|update|delete)[^;]* on public\.game_plan_goals/);
    expect(staffChallenges).toContain("cardinality(goals) = 3 and array_position(goals, null) is null");
  });
  it("pays the same ledger key the member's own route uses, and Bring the Fam's 150 once per guest as a public source", () => {
    expect(staffChallenges).toContain("'survivor challenge', 'season_mission', v_member::text || ':' || v_mission.id::text");
    expect(staffChallenges).toContain("values (v_member, 150, 'bring the fam sign-up bonus', 'fam_signup', v_guest)");
    expect(staffChallenges).toContain("on conflict (source_type, source_id) do nothing");
    expect(staffChallenges).not.toContain("bonus_mission");
  });
  it("only ever ticks a staff or goals challenge of the running season, and opens the bonus window from the staff challenge's week to the season's last day", () => {
    expect(staffChallenges).toContain("coalesce(v_mission.proof, '') not in ('staff', 'goals')");
    expect(staffChallenges).toContain("v_mission.season_id <> v_season.id");
    expect(staffChallenges).toContain("v_today < v_opens or v_today > v_season.ends_on");
  });
});

// The one-off pre-season cleanup (Nash, 4 Dec). The real behaviour is proved against the
// migrations in PGlite outside the repo; these catch a text-level slip at review time.
describe("pre-season cleanup migration", () => {
  const read = (file: string) => readFileSync(path.resolve(process.cwd(), file), "utf8").replace(/--.*$/gm, "").toLowerCase();
  const cleanup = read("supabase/migrations/20261208010000_preseason_cleanup.sql");
  const count = read("scripts/preseason-cleanup-count.sql");
  it("reaches its rows through the seasons row: one season by slug, no ids, member numbers or emails written in", () => {
    expect(cleanup).toContain("from public.seasons where slug = 'summer-survivor-2026'");
    expect(cleanup).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}/);
    expect(cleanup).not.toMatch(/\bt-\d{4}|@[a-z]/);
  });
  it("deletes only from the seven tables it names, each bounded to dates before starts_on", () => {
    const deletes = [...cleanup.matchAll(/delete from public\.(\w+)/g)].map((match) => match[1]).sort();
    expect(deletes).toEqual(["away_workouts", "holiday_weeks", "mission_completions", "points_ledger", "points_ledger", "points_ledger", "share_claims"]);
    expect(cleanup.match(/< s\.starts_on/g)?.length).toBeGreaterThanOrEqual(deletes.length);
  });
  it("never touches visit points or attendance days, and changes no grants or structure", () => {
    expect(cleanup).not.toContain("attendance");
    expect(cleanup).not.toMatch(/\b(grant|revoke|alter|drop|truncate|create)\b/);
  });
  it("writes one audit row as 'system: pre-season cleanup'", () => {
    expect(cleanup).toContain("'system: pre-season cleanup', 'preseason.cleanup'");
  });
  it("only deletes: it never updates a row, so it can never overwrite a mission's words (the season migration sets all mission content)", () => {
    expect(cleanup).not.toMatch(/\bupdate\b/);
    expect(cleanup).not.toContain("season_missions set");
    expect([...cleanup.matchAll(/insert into public\.(\w+)/g)].map((match) => match[1])).toEqual(["admin_audit"]);
  });
  it("has a read-only count query: one statement, no writes, no ids or names in its columns", () => {
    expect(count).not.toMatch(/\b(insert|update|delete|drop|alter|truncate|grant|create)\b/);
    expect(count.trim().match(/;/g)?.length).toBe(1);
    expect(count).not.toMatch(/clubfit_member_id|first_name|email|nickname/);
  });
});

// Member Benchmarks (the real behaviour is proved in PGlite outside the repo; these catch a text-level slip at review time).
describe("benchmarks migration", () => {
  const file = "20261208030000_benchmarks.sql";
  const text = readFileSync(path.join(dir, file), "utf8").replace(/\r\n/g, "\n").replace(/--.*$/gm, "").toLowerCase();
  const handlers = ["handlers.ts", "list.server.ts"].map((name) => readFileSync(path.resolve(process.cwd(), "src/lib/benchmarks", name), "utf8")).join("\n");
  const memberFunctions = ["benchmark_add_exercise(text, text, text)", "benchmark_record(uuid, numeric, int, text)", "benchmark_delete_entry(uuid)", "benchmark_share(uuid)", "benchmark_list()"];
  it("gives nobody a grant or policy on either table, the server role included (member-only, never read by a dashboard)", () => {
    expect(text).toContain("alter table public.benchmark_exercises enable row level security;");
    expect(text).toContain("alter table public.benchmark_entries enable row level security;");
    expect(text).toContain("revoke all on public.benchmark_exercises, public.benchmark_entries from public, anon, authenticated, service_role;");
    expect(text).not.toMatch(/grant[^;]* on public\.benchmark_(exercises|entries)/);
    expect(text).not.toMatch(/create policy[^;]*benchmark_/);
  });
  it("opens exactly five functions to signed-in members, and the formatter to nobody", () => {
    for (const signature of memberFunctions) {
      expect(text, signature).toContain(`revoke all on function public.${signature} from public, anon;`);
      expect(text, signature).toContain(`grant execute on function public.${signature} to authenticated;`);
    }
    expect(text).toContain("revoke all on function public.benchmark_format(text, numeric, int) from public, anon, authenticated, service_role;");
    expect([...text.matchAll(/grant execute on function public\.(\w+)/g)].map((match) => match[1]).sort()).toEqual(
      ["benchmark_add_exercise", "benchmark_delete_entry", "benchmark_list", "benchmark_record", "benchmark_share"]);
    expect(text).not.toMatch(/grant execute[^;]* to [^;]*(anon|public|service_role)/);
  });
  it("seeds the seven defaults with the right unit and direction", () => {
    for (const row of ["'back-squat', 'back squat', 'kg', 'higher'", "'bench-press', 'bench press', 'kg', 'higher'", "'deadlift', 'deadlift', 'kg', 'higher'",
      "'max-pull-ups', 'max pull-ups', 'reps', 'higher'", "'max-push-ups', 'max push-ups', 'reps', 'higher'", "'run-5km', '5 km run', 'seconds', 'lower'", "'row-1000m', '1,000 m row', 'seconds', 'lower'"]) {
      expect(text, row).toContain(row);
    }
  });
  it("limits what can be saved: value by unit, reps for kg only, a note of 140, 20 custom exercises, 30 records a day, no date from the caller", () => {
    expect(text).toContain("check (value >= 1 and value <= 36000)");
    expect(text).toContain("check (reps is null or reps between 1 and 20)");
    expect(text).toContain("check (note is null or char_length(note) <= 140)");
    expect(text).toContain("p_value < 1 or p_value > 500 or p_value * 2 <> trunc(p_value * 2)");
    expect(text).toContain("p_value < 30 or p_value > 36000 or p_value <> trunc(p_value)");
    expect(text).toContain("if p_reps is not null then return jsonb_build_object('result', 'invalid', 'field', 'reps')");
    expect(text).toContain("'benchmark-record:' || v_member::text, 30, 86400");
    expect(text).toContain("'benchmark-exercise:' || v_member::text, 30, 86400");
    expect(text).toContain("archived_at is null) >= 20 then");
    expect(text).not.toMatch(/function public\.benchmark_record\([^)]*(date|recorded_on)/);
  });
  it("pays the side quest through the ledger once, as a public source, and completes the challenge only through survivor_complete_challenge", () => {
    expect(text).toContain("values (v_member, public.benchmark_beat_points(), 'beat your benchmark', 'benchmark_beat', v_member::text || ':' || v_season.id::text)");
    expect(text).toContain("on conflict (source_type, source_id) do nothing");
    expect(text).toContain("public.survivor_complete_challenge(v_w1.id, p_value::int)");
    expect(text).not.toContain("bonus_mission");
    expect(text).not.toMatch(/insert into public\.(season_missions|mission_completions)/);
  });
  it("takes the side quest's points and the member's week-1 time from one place each, and tells the app both", () => {
    expect(text).toContain("create or replace function public.benchmark_beat_points()");
    expect(text).toContain("as $$ select 50 $$;");
    expect(text).toContain("revoke all on function public.benchmark_beat_points() from public, anon, authenticated, service_role;");
    expect(text).toContain("revoke all on function public.benchmark_week1_baseline(uuid, uuid, uuid, date) from public, anon, authenticated, service_role;");
    // Both the payment and the list use the one baseline helper and the one points helper (no second copy of the rule).
    expect(text.match(/public\.benchmark_week1_baseline\(v_member, v_w1\.id, /g)?.length).toBe(2);
    expect(text.match(/public\.benchmark_beat_points\(\)/g)?.length).toBeGreaterThanOrEqual(5);
    expect(text).not.toMatch(/values \(v_member, \d+,/);
    expect(text).toContain("v_side := jsonb_build_object('result', 'done', 'points', public.benchmark_beat_points())");
    // The helper's tie goes to the benchmark entry; the challenge time only wins when it is strictly faster.
    expect(text).toContain("if v_challenge is null or (v_entry is not null and v_entry <= v_challenge) then");
    expect(text).toContain("'benchmark')");
    expect(text).toContain("'challenge')");
    // The list's retest block: week-6 window, joined, not on holiday, already paid, from the ledger key the payment uses.
    expect(text).toContain("'baselineseconds', v_base -> 'seconds', 'baselinesource', v_base -> 'source'".toLowerCase());
    expect(text).toContain("v_today between v_w1.unlocks_on + 35 and v_w1.unlocks_on + 41\n          and exists (select 1 from public.season_members where season_id = v_season.id and member_id = v_member)\n          and not public.holiday_on(v_member, v_season, v_today)");
    expect(text).toContain("'done', exists (select 1 from public.points_ledger where source_type = 'benchmark_beat' and source_id = v_member::text || ':' || v_season.id::text)");
    expect(text).toContain("'exercises', v_out, 'retest', v_retest");
  });
  it("shares only through community_post, built in the database, and only for an improvement", () => {
    expect(text).toContain("public.community_post(");
    expect(text).toContain("'new pb: '");
    expect(text).toContain("if v_prior_value is null or not (case when v_ex.better = 'higher'");
    expect(text).not.toMatch(/insert into public\.community_posts/);
  });
  it("is the only place benchmark numbers go: no security event, no admin action, no dashboard function", () => {
    expect(text).not.toContain("security_events");
    expect(text).not.toContain("admin_requests");
    expect(text).not.toMatch(/function public\.admin_/);
    expect(handlers).not.toMatch(/recordSecurityEvent|security\/events|createAdminClient|supabase\/admin/);
  });
});

// Singlet size pre-order (Nash, 8 Dec). The real behaviour is proved in PGlite outside the repo; these catch a
// text-level slip at review time.
describe("singlet pre-order migration", () => {
  const file = "20261208040000_singlet_preorder.sql";
  const text = readFileSync(path.join(dir, file), "utf8").replace(/\r\n/g, "\n").replace(/--.*$/gm, "").toLowerCase();
  it("adds one nullable date column to seasons and sets 10 Jan 2027 on Summer Survivor 2026 only", () => {
    expect(text).toContain("alter table public.seasons add column singlet_order_cutoff date;");
    expect(text).toContain("update public.seasons set singlet_order_cutoff = date '2027-01-10' where slug = 'summer-survivor-2026';");
    expect([...text.matchAll(/alter table/g)]).toHaveLength(1);
    expect(text).not.toMatch(/\bdrop\b|\bdelete\b/);
  });
  it("is the only change: one function recreated, restated for signed-in members only", () => {
    expect([...text.matchAll(/create or replace function public\.(\w+)/g)].map((match) => match[1])).toEqual(["set_singlet_size"]);
    expect(text).toContain("revoke all on function public.set_singlet_size(text) from public, anon;");
    expect(text).toContain("grant execute on function public.set_singlet_size(text) to authenticated;");
    expect(text).not.toMatch(/grant [^;]* to [^;]*(anon|public|service_role)/);
    expect(text).not.toMatch(/create table|create policy/);
  });
  it("answers exactly saved | locked | invalid | not_joined | not_current | not_running | not_linked, and no longer asks for a target", () => {
    const given = new Set([...text.matchAll(/'result', '(\w+)'/g)].map((match) => match[1]));
    expect(given).toEqual(new Set(["not_linked", "not_running", "invalid", "not_joined", "not_current", "locked"]));
    expect(text).toContain("'saved' else 'not_joined'");
    expect(text).not.toContain("size_saved");
    expect(text).not.toContain("not_reached");
    // The targets are only used to tell a finisher from a lapsed non-finisher, never to refuse a pre-order.
    expect(text.match(/target_sessions/g)).toHaveLength(1);
  });
  it("locks only after the last day, and only a member who already has a size; a first pick still goes through", () => {
    expect(text).toContain("if v_season.singlet_order_cutoff is not null and v_today > v_season.singlet_order_cutoff and v_has is not null then");
    expect(text).toContain("return jsonb_build_object('result', 'locked')");
  });
  it("keeps the 14-day window after the season, the joined check on this season's own row, and the earned-it exception for a lapsed member (L7)", () => {
    expect(text).toContain("x.ends_on < v_today and x.ends_on >= v_today - 14");
    expect(text).toContain("where sm.season_id = v_season.id and sm.member_id = v_member;");
    expect(text).toContain("if not public.member_current(v_member)\n     and (public.own_season_sessions(v_season, v_member) < v_season.target_sessions\n          or public.own_season_points(v_season, v_member) < coalesce(v_season.target_points, 0)) then");
    expect(text).toContain("update public.season_members set singlet_size = p_size where season_id = v_season.id and member_id = v_member;");
  });
});

// The gym goal counts every member's check-ins (Nash, 8 Dec). The real behaviour is proved in PGlite outside the
// repo; these catch a text-level slip at review time.
describe("gym month total migration", () => {
  const file = "20261208050000_gym_month_total.sql";
  const text = readFileSync(path.join(dir, file), "utf8").replace(/\r\n/g, "\n").replace(/--.*$/gm, "").toLowerCase();
  it("stores one aggregate row per month with no member in it, and nobody can touch the table directly", () => {
    const table = text.match(/create table public\.community_goal_progress \(([\s\S]*?)\n\);/)![1]!;
    expect(table).toContain("month date primary key check (extract(day from month) = 1)");
    expect(table).toContain("member_days int not null check (member_days >= 0)");
    expect(table).not.toMatch(/member_id|members|clubfit|email/);
    expect(text).toContain("alter table public.community_goal_progress enable row level security;");
    expect(text).toContain("revoke all on public.community_goal_progress from public, anon, authenticated, service_role;");
    expect(text).not.toMatch(/grant[^;]* on public\.community_goal_progress/);
    expect(text).not.toMatch(/create policy[^;]*community_goal_progress/);
  });
  it("the receiver is the server role's only: not callable by visitors or members", () => {
    expect(text).toContain("revoke all on function public.apply_gym_month_totals(jsonb) from public, anon, authenticated;");
    expect(text).toContain("grant execute on function public.apply_gym_month_totals(jsonb) to service_role;");
    expect(text).toContain("revoke all on function public.month_gym_total(date) from public, anon, authenticated, service_role;");
    expect(text).not.toMatch(/grant execute on function public\.(apply_gym_month_totals|month_gym_total|admin_community_goal|award_community_goal)[^;]* to [^;]*(anon|authenticated|public)/);
  });
  it("keeps the newest count by (as_of, event_seq), never adds, and refuses impossible ones", () => {
    expect(text).toContain("set member_days = excluded.member_days, as_of = excluded.as_of, event_seq = excluded.event_seq");
    expect(text).toContain("where (excluded.as_of, excluded.event_seq) > (p.as_of, p.event_seq);");
    expect(text).not.toMatch(/member_days = [a-z_.]*member_days \+/);
    expect(text).toContain("or v_asof > public.gym_today() + 1 then");
    expect(text).toContain("extract(day from v_month) <> 1");
    expect(text).toContain("insert into public.sync_events (event_id) values (e->>'event_id') on conflict do nothing;");
  });
  it("the members' goal, staff's goal and the daily settle all use the one total; yours stays the member's own count", () => {
    expect(text.match(/public\.month_gym_total\(/g)?.length).toBe(5); // its definition, its revoke, and the three functions that call it
    expect(text).toContain("'current', public.month_gym_total(v_month), 'yours', public.month_checkins(v_month, v_member)");
    expect(text).toContain("'current', public.month_gym_total(v_month), 'settled'");
    expect(text).toContain("if public.month_gym_total(g.month) >= g.target then");
    // Falls back to the linked members' count when no row exists for the month.
    expect(text).toContain("coalesce((select g.member_days from public.community_goal_progress g where g.month = p_month),\n                  public.month_checkins(p_month, null))");
    // The per-member reward test is unchanged: each winner needs min_visits of their OWN check-ins.
    expect(text).toContain("public.month_checkins(g.month, m.id) >= g.min_visits");
  });
  it("restates the goal functions' grants as they were, and recreates only these four functions", () => {
    expect([...text.matchAll(/create or replace function public\.(\w+)/g)].map((match) => match[1])).toEqual(
      ["apply_gym_month_totals", "month_gym_total", "community_goal", "admin_community_goal", "award_community_goal"]);
    expect(text).toContain("grant execute on function public.community_goal() to authenticated;");
    expect(text).toContain("revoke all on function public.community_goal() from public, anon;");
    expect(text).toContain("grant execute on function public.admin_community_goal(date) to service_role;");
    expect(text).toContain("grant execute on function public.award_community_goal() to service_role;");
  });
});

// Badges (Nash, 7 Dec). The real behaviour is proved in PGlite outside the repo; these catch a text-level slip at review time.
describe("badges migration", () => {
  const file = "20261208060000_badges.sql";
  const text = readFileSync(path.join(dir, file), "utf8").replace(/\r\n/g, "\n").replace(/--.*$/gm, "").toLowerCase();
  const helpers = ["badge_target(text)", "badge_rank(text)", "badge_grant(uuid, text)", "member_best_badge(uuid)", "badge_counts(uuid)", "badges_refresh_member(uuid)"];
  it("keeps the badge table to the member's own reading: no direct write for anyone, the server role included", () => {
    expect(text).toContain("alter table public.member_badges enable row level security;");
    expect(text).toContain("revoke all on public.member_badges from public, anon, authenticated, service_role;");
    expect(text).toContain("for select to authenticated using (member_id = (select public.current_member_id()));");
    expect(text).toContain("grant select on public.member_badges to authenticated;");
    expect(text).not.toMatch(/grant[^;]*(insert|update|delete)[^;]* on public\.member_badges/);
    expect(text).not.toMatch(/grant[^;]* on public\.member_badges to [^;]*(anon|service_role|public)/);
    expect(text.match(/create policy [^;]* on public\.member_badges/g)).toHaveLength(1);
    expect(text).toContain("primary key (member_id, badge)");
  });
  it("allows exactly the eleven badges the app has art for", () => {
    const check = text.match(/check \(badge in \(([^)]*)\)\)/)![1]!;
    expect([...check.matchAll(/'([a-z0-9-]+)'/g)].map((match) => match[1]).sort()).toEqual(
      ["contributor", "core-mission", "early-bird", "first-post", "monthly-challenge", "streak-12", "streak-26", "streak-4", "streak-52", "streak-8", "summer-survivor"]);
  });
  it("closes every internal helper to everyone, the server role included; opens only the five public functions", () => {
    for (const signature of helpers) expect(text, signature).toContain(`revoke all on function public.${signature} from public, anon, authenticated, service_role;`);
    expect(text).toContain("revoke all on function public.my_badges() from public, anon;");
    expect(text).toContain("grant execute on function public.my_badges() to authenticated;");
    expect(text).toContain("revoke all on function public.badge_mark_seen(text) from public, anon;");
    expect(text).toContain("grant execute on function public.badge_mark_seen(text) to authenticated;");
    expect(text).toContain("grant execute on function public.award_badges_daily() to service_role;");
    expect(text).toContain("grant execute on function public.record_streak_badges(jsonb) to service_role;");
    expect([...text.matchAll(/grant execute on function public\.(\w+)/g)].map((match) => match[1]).sort()).toEqual(
      ["apply_attendance_days", "award_badges_daily", "badge_mark_seen", "community_feed", "my_badges", "record_streak_badges", "unlink_member"]);
  });
  it("never reads physio, coaching or clinic data: the only days read are gym or recovery days (early bird) and all counted days (core mission), and no clinic function appears", () => {
    expect(text).toContain("v_kinds && array['gym', 'recovery']::text[]");
    expect(text).toContain("d.early_bird and d.kinds && array['gym', 'recovery']::text[]");
    expect(text).not.toMatch(/physio|coaching|clinic|bonus_mission|admin_/);
  });
  it("stores the early-bird flag on a day only when the day has a gym or recovery visit, and a re-send replaces it", () => {
    expect(text).toContain("alter table public.attendance_days add column early_bird boolean not null default false;");
    expect(text).toContain("v_early := coalesce((e->>'early_bird')::boolean, false) and v_kinds && array['gym', 'recovery']::text[];");
    expect(text).toContain("early_bird = excluded.early_bird");
    expect(text).toContain("where d.seq < excluded.seq");
    // The rest of the day function is as it was: the same points rule, the same de-duplication and the same limits.
    expect(text).toContain("insert into public.sync_events (event_id) values (e->>'event_id') on conflict do nothing;");
    expect(text).toContain("jsonb_array_length(p_events) > 1000");
  });
  it("sets the thresholds and the order in one place each", () => {
    expect(text).toContain("when 'early-bird' then 5 when 'core-mission' then 8 when 'contributor' then 10 when 'first-post' then 1");
    expect(text).toContain("when 'streak-4' then 4 when 'streak-8' then 8 when 'streak-12' then 12 when 'streak-26' then 26 when 'streak-52' then 52");
    expect(text).toContain("when 'streak-52' then 1 when 'streak-26' then 2 when 'summer-survivor' then 3 when 'streak-12' then 4");
    expect(text).toContain("foreach n in array array[4, 8, 12, 26, 52] loop");
  });
  it("settles the monthly challenge only for a finished month, once its final count is in or on day 8; the goal's own target and minimum decide", () => {
    expect(text).toContain("x.month < date_trunc('month', v_today)::date");
    expect(text).toContain("p.as_of = (g.month + interval '1 month')::date - 1");
    expect(text).toContain("or v_today >= (g.month + interval '1 month')::date + 7");
    expect(text).toContain("and public.month_gym_total(g.month) >= g.target");
    expect(text).toContain("and public.month_checkins(g.month, p_member) >= g.min_visits");
  });
  it("never removes a badge: the only delete is the unlink's, scoped to the one member", () => {
    expect([...text.matchAll(/delete from public\.member_badges[^;]*;/g)].map((match) => match[0])).toEqual(["delete from public.member_badges where member_id = p_member_id;"]);
    expect(text).not.toMatch(/update public\.member_badges set (badge|earned_at|member_id)/);
    expect(text).toContain("update public.member_badges set seen_at = coalesce(seen_at, now()) where member_id = v_member and badge = p_badge;");
  });
  it("carries the author's and replier's one best badge in the feed, and recreates only the functions it must", () => {
    expect(text).toContain("photo_id uuid, photo_alt text, photo_state text, badge text)");
    expect(text).toContain("'badge', public.member_best_badge(rm.id)) order by r.created_at)");
    expect(text).toContain("public.member_best_badge(p.member_id)");
    expect(text).toContain("order by public.badge_rank(b.badge) limit 1");
    expect([...text.matchAll(/create (?:or replace )?function public\.(\w+)/g)].map((match) => match[1])).toEqual([
      "apply_attendance_days", "badge_target", "badge_rank", "badge_grant", "member_best_badge", "badge_counts", "badges_refresh_member", "award_badges_daily",
      "record_streak_badges", "my_badges", "badge_mark_seen", "community_feed", "unlink_member"]);
  });
});
