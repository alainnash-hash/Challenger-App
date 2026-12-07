// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb } from "../../../scripts/pglite-db.mjs";

// Profile photo + display name (Jimmy's brief from Nash, 7 Dec), against the real migrations in PGlite.
// The name rule lives in the database so no path skips it; the photo rows say which file is wanted.
// Synthetic data only: example.test emails, ANON member numbers, random ids.

let db: PGlite;
const rows = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await db.query<T>(sql, params)).rows;
const one = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await rows<T>(sql, params))[0]!;
const errorOf = async (fn: () => Promise<unknown>) => { try { await fn(); return ""; } catch (e) { return e instanceof Error ? e.message : String(e); } };
async function as<T>(role: string, uid: string | null, fn: () => Promise<T>): Promise<T> {
  await db.exec(`select set_config('app.uid', '${uid ?? ""}', false); set role ${role};`);
  try { return await fn(); } finally { await db.exec("reset role; select set_config('app.uid', '', false);"); }
}
type Member = { id: string; auth: string };
let n = 0;
async function member(firstName = "Sam", status = "active"): Promise<Member> {
  n += 1;
  const auth = (await one<{ id: string }>("insert into auth.users (id) values (gen_random_uuid()) returning id")).id;
  const id = (await one<{ id: string }>(
    "insert into public.members (auth_user_id, clubfit_member_id, first_name, email, status) values ($1, $2, $3, $4, $5) returning id",
    [auth, `ANON-P${n}`, firstName, `member${n}@example.test`, status])).id;
  return { id, auth };
}
const setName = (m: Member, name: string) => as("authenticated", m.auth, () => one<{ r: Record<string, unknown> }>("select public.set_display_name($1) as r", [name])).then((x) => x.r);
const problem = async (name: string) => (await one<{ p: string | null }>("select public.display_name_problem($1) as p", [name])).p;

beforeAll(async () => { db = (await migratedDb()).db; }, 120_000);

describe("the display name rule", () => {
  it.each([
    ["Sam", null], ["Zoë  K", null], ["  Big   Mike  ", null], ["DJ 5am", null], ["李明", null], ["J.", null],
    ["a", "too_short"], ["", "too_short"], ["   ", "too_short"], ["x".repeat(25), "too_long"],
    ["!!", "no_letters"], ["🔥🔥", "no_letters"], ["... ---", "no_letters"],
    ["fuckface", "blocked"], ["F U C K", "blocked"], ["sh1t", "blocked"], ["Big Ass", "blocked"], ["b!tch", "blocked"],
    ["Cassie", null], ["Dickson", null], ["Hancock", null], ["Nazira", null], ["Grape", null],
    // Real names and words that contain a blocked word (Jimmy, 7 Dec) pass; the word on its own, or hidden, does not.
    ["Yamashita", null], ["Kinoshita", null], ["Matsushita", null], ["Morishita", null], ["The Therapist", null], ["Therapist Tom", null],
    ["S H I T", "blocked"], ["shithead", "blocked"], ["Shita", "blocked"], ["Yamashita shit", "blocked"], ["Shitherapist", "blocked"],
    ["The Rapist", "blocked"], ["r4pist", "blocked"], ["Serialrapist", "blocked"],
  ])("%j -> %j", async (name, expected) => {
    expect(await problem(name)).toBe(expected);
  });
});

describe("setting a display name", () => {
  it("a member can no longer write the nickname column directly (the grant is gone)", async () => {
    const m = await member();
    expect(await errorOf(() => as("authenticated", m.auth, () => rows("update public.members set nickname = 'fuckface' where auth_user_id = auth.uid()"))))
      .toMatch(/permission denied/);
  });
  it("saves the tidied name, records old and new, and refuses a blocked one without changing anything", async () => {
    const m = await member("Sam");
    expect(await setName(m, "  Big   Sam ")).toEqual({ result: "saved", name: "Big Sam" });
    expect(await setName(m, "shithead")).toEqual({ result: "invalid", reason: "blocked" });
    expect(await setName(m, "Sammy")).toEqual({ result: "saved", name: "Sammy" });
    expect(await setName(m, "")).toEqual({ result: "saved", name: "Sam" });
    const trail = await rows<{ old_name: string | null; new_name: string | null; changed_by: string }>(
      "select old_name, new_name, changed_by from public.display_name_changes where member_id = $1 order by id", [m.id]);
    expect(trail).toEqual([
      { old_name: null, new_name: "Big Sam", changed_by: "member" },
      { old_name: "Big Sam", new_name: "Sammy", changed_by: "member" },
      { old_name: "Sammy", new_name: null, changed_by: "member" },
    ]);
  });
  it("an unlinked or pending member gets not_linked, and members can't read the trail", async () => {
    const pending = await member("Pat", "pending_link");
    expect(await setName(pending, "Patty")).toEqual({ result: "not_linked" });
    const m = await member();
    expect(await errorOf(() => as("authenticated", m.auth, () => rows("select * from public.display_name_changes")))).toMatch(/permission denied/);
  });
  it("staff reset clears the name back to the first name, with who did it", async () => {
    const m = await member("Alex");
    await setName(m, "Lex");
    const number = (await one<{ c: string }>("select clubfit_member_id as c from public.members where id = $1", [m.id])).c;
    const reset = await as("service_role", null, () => one<{ r: unknown }>("select public.admin_reset_display_name($1, 'Coach K') as r", [number]));
    expect(reset.r).toEqual({ result: "reset" });
    expect((await one("select nickname from public.members where id = $1", [m.id])).nickname).toBeNull();
    expect(await one("select old_name, new_name, changed_by from public.display_name_changes where member_id = $1 order by id desc limit 1", [m.id]))
      .toEqual({ old_name: "Lex", new_name: null, changed_by: "staff: Coach K" });
    expect((await as("service_role", null, () => one<{ r: unknown }>("select public.admin_reset_display_name('ANON-NOPE', 'Coach K') as r"))).r)
      .toEqual({ result: "not_found" });
    expect(await errorOf(() => as("authenticated", m.auth, () => rows("select public.admin_reset_display_name($1, 'x')", [number])))).toMatch(/permission denied/);
  });
});

describe("profile photos", () => {
  const save = (m: Member, photo: string) => as("authenticated", m.auth, () => one<{ r: Record<string, unknown> }>("select public.set_profile_photo($1, 1000) as r", [photo])).then((x) => x.r);
  const queued = async () => (await rows<{ path: string }>("select path from public.storage_purge_queue where done_at is null")).map((r) => r.path);
  it("one photo per member: replacing queues the old file, and the path never holds a member number", async () => {
    const m = await member();
    const first = crypto.randomUUID();
    const second = crypto.randomUUID();
    expect(await save(m, first)).toEqual({ result: "saved", photo: first });
    expect(await save(m, second)).toEqual({ result: "saved", photo: second });
    const row = await one<{ path: string }>("select path from public.profile_photos where member_id = $1", [m.id]);
    expect(row.path).toBe(`profiles/${second}.jpg`);
    expect(await queued()).toContain(`profiles/${first}.jpg`);
  });
  it("removing it queues the file; staff can remove it too", async () => {
    const m = await member();
    const photo = crypto.randomUUID();
    await save(m, photo);
    expect((await as("authenticated", m.auth, () => one<{ r: unknown }>("select public.remove_profile_photo() as r"))).r).toEqual({ result: "removed" });
    expect((await as("authenticated", m.auth, () => one<{ r: unknown }>("select public.remove_profile_photo() as r"))).r).toEqual({ result: "none" });
    expect(await queued()).toContain(`profiles/${photo}.jpg`);
    const other = crypto.randomUUID();
    await save(m, other);
    const number = (await one<{ c: string }>("select clubfit_member_id as c from public.members where id = $1", [m.id])).c;
    expect((await as("service_role", null, () => one<{ r: unknown }>("select public.admin_remove_profile_photo($1) as r", [number]))).r).toEqual({ result: "removed" });
    expect(await queued()).toContain(`profiles/${other}.jpg`);
  });
  it("only a linked member can look a photo up; members never read the table", async () => {
    const owner = await member();
    const viewer = await member();
    const pending = await member("Pat", "pending_link");
    const photo = crypto.randomUUID();
    await save(owner, photo);
    const access = (m: Member) => as("authenticated", m.auth, () => rows<{ path: string }>("select * from public.profile_photo_access($1)", [photo]));
    expect(await access(viewer)).toEqual([{ path: `profiles/${photo}.jpg` }]);
    expect(await access(pending)).toEqual([]);
    expect(await errorOf(() => as("anon", null, () => rows("select * from public.profile_photo_access($1)", [photo])))).toMatch(/permission denied/);
    expect(await errorOf(() => as("authenticated", viewer.auth, () => rows("select * from public.profile_photos")))).toMatch(/permission denied/);
  });
  it("the daily orphan sweep keeps profile photos", async () => {
    const m = await member();
    const photo = crypto.randomUUID();
    await save(m, photo);
    await db.query("insert into storage.objects (bucket_id, name, created_at) values ('community-photos', $1, now() - interval '2 days'), ('community-photos', 'profiles/stray.jpg', now() - interval '2 days')", [`profiles/${photo}.jpg`]);
    const orphans = (await as("service_role", null, () => rows<{ name: string }>("select * from public.photo_orphans(60)"))).map((r) => r.name);
    expect(orphans).toContain("profiles/stray.jpg");
    expect(orphans).not.toContain(`profiles/${photo}.jpg`);
  });
});

describe("the member's own profile", () => {
  it("my_profile gives the name others see, the nickname and the photo; null when not linked", async () => {
    const m = await member("Jo");
    const mine = () => as("authenticated", m.auth, () => one<{ r: unknown }>("select public.my_profile() as r")).then((x) => x.r);
    expect(await mine()).toEqual({ name: "Jo", nickname: null, avatar: null });
    await setName(m, "Jojo");
    const photo = crypto.randomUUID();
    await as("authenticated", m.auth, () => rows("select public.set_profile_photo($1, 1000)", [photo]));
    expect(await mine()).toEqual({ name: "Jojo", nickname: "Jojo", avatar: photo });
    const pending = await member("Pat", "pending_link");
    expect((await as("authenticated", pending.auth, () => one<{ r: unknown }>("select public.my_profile() as r"))).r).toBeNull();
  });
});

describe("where members see each other", () => {
  it("the feed and both boards carry each person's photo (or null)", async () => {
    const author = await member("Robin");
    const photo = crypto.randomUUID();
    await as("authenticated", author.auth, () => rows("select public.set_profile_photo($1, 1000)", [photo]));
    await db.query("insert into public.community_posts (member_id, body) values ($1, 'Fixture post')", [author.id]);
    const feed = await as("authenticated", author.auth, () => rows<{ avatar: string | null; name: string }>("select avatar, name from public.community_feed(50) where body = 'Fixture post'"));
    expect(feed).toEqual([{ avatar: photo, name: "Robin" }]);
    const columns = async (fn: string) => (await rows<{ c: string }>(
      "select unnest(proargnames) as c from pg_proc where proname = $1 and pronamespace = 'public'::regnamespace", [fn])).map((r) => r.c);
    expect(await columns("leaderboard_week")).toContain("avatar");
    expect(await columns("leaderboard_season")).toContain("avatar");
  });
});
