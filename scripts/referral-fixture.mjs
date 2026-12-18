// Bring a friend v2: sample rows and answers for the sync and the staff dashboard (Jimmy, 18 Dec: "one invite row in
// each state, after each admin step; the exact answer from each admin function ... both for success and for each
// refusal"). Runs every migration into PGlite (scripts/pglite-db.mjs) with synthetic members only; nothing here
// reaches a real database, GHL or ClubFit.
//
//   node scripts/referral-fixture.mjs > referral-fixture.json
//
// Each call is printed with the SQL function's raw answer ("sql") and what the HTTP route sends back for it ("http"),
// as mapped in src/app/api/admin/referral-invites/step/route.ts, src/app/api/admin/referrals/step/route.ts and the two
// GET routes. Contract: docs/referral-invites-contract.md. Ids, dates and timestamps change on every run.
import { migratedDb } from "./pglite-db.mjs";

const { db } = await migratedDb();
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0];
const as = async (uid, fn) => {
  await db.exec(`select set_config('app.uid', '${uid}', false); set role authenticated;`);
  try { return await fn(); } finally { await db.exec("reset role; select set_config('app.uid', '', false);"); }
};

await db.exec("update public.settings set points_start_date = '2026-12-01', referral_card_on = true");
const today = (await one("select (now() at time zone 'Australia/Melbourne')::date::text as d")).d;
const dayOffset = async (days) => (await one("select ($1::date + $2::int)::text as d", [today, days])).d;

let n = 0;
async function member() {
  n += 1;
  const auth = (await one("insert into auth.users (id) values (gen_random_uuid()) returning id")).id;
  const number = `TEST${1000 + n}`;
  await one(
    `insert into public.members (auth_user_id, clubfit_member_id, first_name, email, status, show_on_leaderboard, entitlements)
     values ($1, $2, 'Sam', $3, 'active', true, $4) returning id`,
    [auth, number, `member${n}@example.test`, JSON.stringify({ current: true, member_class: "customer", plan_kind: "membership" })]);
  const code = await as(auth, async () => (await one("select public.my_referral_code() as r")).r.code);
  return { number, code };
}
let friends = 0;
async function invite(m, first = "Alex") {
  friends += 1;
  const email = `friend${friends}@example.test`;
  const mobile = `+6141${String(friends).padStart(7, "0")}`;
  const r = (await one("select public.submit_referral_invite($1, $2, 'Ng', $3, $4) as r", [m.code, first, email, mobile])).r;
  if (r.result !== "stored") throw new Error(`invite not stored: ${r.result}`);
  return (await one("select id from public.referral_invites where email = $1", [email])).id;
}

// The two GET routes: { rows } with 200.
const pull = async (state) => {
  const rows = (await one("select public.admin_referral_invites($1, 200, null) as r", [state])).r;
  return { sql: rows, http: { status: 200, body: { rows } } };
};
const rewards = async (state) => {
  const rows = (await one("select public.admin_referral_rewards($1, 200) as r", [state])).r;
  return { sql: rows, http: { status: 200, body: { rows } } };
};
// The two POST routes, mapped as the route files do.
const stepHttp = (result, conflicts) =>
  result === "done" || result === "already" ? { status: 200, body: { ok: true, state: result } }
  : result === "not_found" ? { status: 404, body: { error: "not_found" } }
  : result === "invalid" ? { status: 400, body: { error: "invalid" } }
  : conflicts.includes(result) ? { status: 409, body: { error: result } }
  : { status: 503, body: { error: "unavailable" } };
const inviteStep = async (label, id, step, memberNumber = null, joinedOn = null) => {
  const sql = (await one("select public.admin_referral_invite_step($1, $2, $3, $4, 'AHP sync') as r", [id, step, memberNumber, joinedOn])).r;
  return { label, request: { id, step, memberNumber, joinedOn }, sql, http: stepHttp(sql.result, ["taken", "wrong_state", "expired"]) };
};
const rewardStep = async (label, id, step, staff = "Evan") => {
  const sql = (await one("select public.admin_referral_reward_step($1, $2, $3) as r", [id, step, staff])).r;
  return { label, request: { id, step }, sql, http: stepHttp(sql.result, ["not_joined"]) };
};
// The whole row as stored, after a step (the sync never reads this table directly; it's here to show the state).
const row = (id) => one(
  `select id, state, first_name as "firstName", last_name as "lastName", email, mobile, created_at as "createdAt",
          expires_at as "expiresAt", state_at as "stateAt", joined_member_number as "joinedMemberNumber",
          joined_on as "joinedOn", payout_given_at as "payoutGivenAt", payout_given_by as "payoutGivenBy"
   from public.referral_invites where id = $1`, [id]);
const points = async (number) => (await one(
  `select coalesce(sum(l.amount), 0)::int as s from public.points_ledger l join public.members m on m.id = l.member_id
   where m.clubfit_member_id = $1 and l.source_type in ('referral', 'referral_undo')`, [number])).s;

const out = { generatedFor: "Bring a friend sync and staff dashboard (synthetic data, PGlite)", today, timezone: "Australia/Melbourne" };

// 1. One invite walked through every state.
const x = await member();
const main = await invite(x, "Alex");
const happy = { member: x.number, steps: [] };
happy.steps.push({ after: "friend submitted the form", row: await row(main), pullNew: await pull("new") });
happy.steps.push({ ...(await inviteStep("lead_created", main, "lead_created")), row: await row(main), pullLeadCreated: await pull("lead_created") });
happy.steps.push({ ...(await inviteStep("joined", main, "joined", "TEST9001", today)), row: await row(main), memberReferralPoints: await points(x.number), rewardsDue: await rewards("due") });
happy.steps.push({ ...(await rewardStep("payout_given", main, "payout_given")), row: await row(main), rewardsDue: await rewards("due"), rewardsAll: await rewards("all") });
happy.steps.push({ ...(await rewardStep("undo_payout", main, "undo_payout")), row: await row(main) });
happy.steps.push({ ...(await rewardStep("take_back", main, "take_back")), row: await row(main), memberReferralPoints: await points(x.number), rewardsAll: await rewards("all") });
out.inviteWalkthrough = happy;

// 2. The other end states.
const y = await member();
const notNew = await invite(y, "Robin");
const notNewStep = await inviteStep("not_new", notNew, "not_new");
const expiring = await invite(y, "Kim");
await db.query("update public.referral_invites set created_at = created_at - interval '61 days', expires_at = expires_at - interval '61 days' where id = $1", [expiring]);
const closedCount = (await one("select public.close_expired_referral_invites() as c")).c;
out.otherStates = {
  not_new: { ...notNewStep, row: await row(notNew) },
  closed: { after: "close_expired_referral_invites (daily clean-up), 61 days after the scan", closedCount, row: await row(expiring) },
};

// 3. Every refusal from admin_referral_invite_step.
const z = await member();
const a = await invite(z), b = await invite(z), c = await invite(z), d = await invite(z);
for (const id of [a, b, c, d]) await inviteStep("setup", id, "lead_created");
await inviteStep("setup", a, "joined", "TEST9002", today);
await db.query("update public.referral_invites set created_at = created_at - interval '60 days', expires_at = expires_at - interval '60 days' where id = $1", [d]);
const lastDayOfD = (await one("select (expires_at at time zone 'Australia/Melbourne')::date::text as d from public.referral_invites where id = $1", [d])).d;
const dayAfterD = (await one("select ($1::date + 1)::text as d", [lastDayOfD])).d;
out.inviteStepAnswers = [
  await inviteStep("already: lead_created again", b, "lead_created"),
  await inviteStep("already: joined again with the same number (case ignored)", a, "joined", "test9002", today),
  await inviteStep("wrong_state: joined again with a different number", a, "joined", "TEST9099", today),
  await inviteStep("wrong_state: lead_created on an invite already joined", a, "lead_created"),
  await inviteStep("wrong_state: not_new on a closed invite", expiring, "not_new"),
  await inviteStep("wrong_state: joined on a not_new invite", notNew, "joined", "TEST9003", today),
  await inviteStep("taken: that member number is already joined on another invite", b, "joined", "TEST9002", today),
  await inviteStep("expired: joinedOn after the invite's last day", d, "joined", "TEST9004", dayAfterD),
  await inviteStep("invalid: joined without memberNumber", c, "joined", null, today),
  await inviteStep("invalid: joined without joinedOn", c, "joined", "TEST9005", null),
  await inviteStep("invalid: memberNumber is the referrer's own", c, "joined", z.number, today),
  await inviteStep("invalid: joinedOn before the friend scanned", c, "joined", "TEST9006", await dayOffset(-1)),
  await inviteStep("invalid: unknown step", c, "confirmed"),
  await inviteStep("not_found: no such invite", "00000000-0000-0000-0000-000000000000", "not_new"),
];

// 4. Every refusal from admin_referral_reward_step.
const w = await member();
const joined = await invite(w), waiting = await invite(w);
await inviteStep("setup", joined, "lead_created");
await inviteStep("setup", joined, "joined", "TEST9010", today);
out.rewardStepAnswers = [
  await rewardStep("done: payout_given", joined, "payout_given"),
  await rewardStep("already: payout_given again", joined, "payout_given"),
  await rewardStep("done: undo_payout", joined, "undo_payout"),
  await rewardStep("already: undo_payout when not given", joined, "undo_payout"),
  await rewardStep("not_joined: the friend hasn't signed up", waiting, "payout_given"),
  await rewardStep("invalid: unknown step", joined, "dismiss"),
  await rewardStep("invalid: staff name empty", joined, "payout_given", ""),
  await rewardStep("not_found: no such invite", "00000000-0000-0000-0000-000000000000", "payout_given"),
  await rewardStep("done: take_back", joined, "take_back"),
  await rewardStep("already: take_back again", joined, "take_back"),
  await rewardStep("not_joined: payout_given after take_back", joined, "payout_given"),
];

// 5. The two lists at the end, and what the pull refuses to list.
out.finalLists = {
  pullNew: await pull("new"),
  pullLeadCreated: await pull("lead_created"),
  pullOtherState: { note: "state other than new or lead_created: the SQL answers []; the route refuses it with 400 invalid first", sql: (await one("select public.admin_referral_invites('joined', 200, null) as r")).r },
  rewardsDue: await rewards("due"),
  rewardsAll: await rewards("all"),
};

process.stdout.write(JSON.stringify(out, null, 2) + "\n");
await db.close();
