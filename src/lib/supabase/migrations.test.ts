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
