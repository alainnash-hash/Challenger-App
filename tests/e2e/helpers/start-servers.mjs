import { createServer } from "node:http";
import { createHash, createHmac } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Loopback-only Auth fixture. No endpoint here sends email or contacts Supabase.
const require = createRequire(import.meta.url);
const next = require.resolve("next/dist/bin/next");
let fixtureBuild = false;
for (const file of readdirSync(".next/server", { recursive: true }).filter((name) => name.endsWith(".js"))) {
  const source = readFileSync(join(".next/server", file), "utf8");
  if (/https:\/\/[a-z0-9-]+\.supabase\.co/i.test(source)) {
    throw new Error("Browser tests refuse a build containing a hosted Supabase URL.");
  }
  if (source.includes("http://127.0.0.1:3101")) fixtureBuild = true;
}
if (!fixtureBuild || process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:3101") {
  throw new Error("Browser tests require the loopback Auth fixture at build and runtime.");
}
const user = {
  id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated",
  email: "member@example.test", email_confirmed_at: "2026-01-01T00:00:00Z",
  created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z",
  app_metadata: { provider: "email", providers: ["email"] }, user_metadata: {}, identities: [], is_anonymous: false,
};
const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
const issued = Math.floor(Date.now() / 1000);
const payload = `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, aud: "authenticated", role: "authenticated", email: user.email, iat: issued, exp: issued + 3600 })}`;
const token = `${payload}.${createHmac("sha256", "fixture-signing-key-not-a-real-secret").update(payload).digest("base64url")}`;

// Sample TV data around the given day (names are made up, as in the design's preview).
function tvSnapshot(today) {
  const month = today.slice(0, 8) + "01";
  // /fixture/tv-people?n=N puts only the first N people on the week and season boards (null: all ten).
  const board = (rows, sessions = false) => rows.slice(0, tvPeople ?? rows.length)
    .map(([name, points, s], i) => ({ place: i + 1, name, points, sessions: sessions ? s : 3, photo: null }));
  const end = new Date(Date.parse(today + "T00:00:00Z") + 3 * 86400000).toISOString().slice(0, 10);
  return {
    today, goal: { month, target: 2500, current: 1486 }, checkins_today: 62,
    season: { name: "Summer Survivor", ends_on: "2027-01-17", target_sessions: 20, target_points: 600 },
    week: board([["Sam K.", 420], ["Mia R.", 385], ["Josh T.", 360], ["Ella M.", 340], ["Tom B.", 310], ["Zoe P.", 295], ["Liam C.", 280], ["Ava D.", 265], ["Noah W.", 250], ["Ruby S.", 240]]),
    standings: board([["Mia R.", 1240, 14], ["Sam K.", 1185, 13], ["Josh T.", 1090, 12], ["Tom B.", 980, 11], ["Ella M.", 955, 11], ["Ava D.", 870, 10], ["Zoe P.", 820, 9], ["Liam C.", 790, 9], ["Noah W.", 760, 8], ["Ruby S.", 745, 8]], true),
    all_time: [["Josh T.", 612], ["Ruby S.", 588], ["Sam K.", 541], ["Tom B.", 497], ["Mia R.", 455], ["Noah W.", 431], ["Ella M.", 402], ["Ava D.", 377]]
      .map(([name, visits], i) => ({ place: i + 1, name, visits, photo: null })),
    // One a person, newest first, six at most (20261210030000).
    wins: [["Timothy", "streak-12", 4], ["Mia R.", "early-bird", 0], ["Tom B.", "first-post", 1], ["Ella M.", "monthly-challenge", 0],
      ["Noah W.", "core-mission", 2], ["Ava D.", "summer-survivor", 0]].map(([name, badge, more]) => ({ name, badge, more, photo: null })),
    birthdays: [{ first: "Sam", lastInitial: "K" }, { first: "Ruby", lastInitial: "S" }],
    challenge: { week: 2, title: "Christmas Countdown 25", body: "12 exercises", points: 50, ends_on: end },
    announcements: [{ id: "a1", title: "Asset Christmas Party", body: "Our Christmas party is at Swing & Serve. RSVP so we know you’re coming.",
      date_line: "Sat 12 Dec · Swing & Serve", image: "/tv/christmas-rsvp-qr.png", image_label: "RSVP here" }],
  };
}
let challenge;
let tvPeople = null;
let codeIssued = false;
let consumed = true;
let revoked = false;
let refreshes = 0;
// Every request the app makes to this fake Supabase (fixture endpoints aside), to count what a page view costs.
let requests = 0;
// When on, refreshes answer 429 like Supabase over its per-address limit.
let refreshLimited = false;
let joins = 0;
// The member's recovery room log for today (my_recovery_today and friends). The fixture member isn't linked, so it
// starts not_linked; POST /fixture/recovery?state=open|logged|not_eligible|staff sets it.
let recoveryState = "not_linked";
let recoveryLogs = 0;
// Home's one read (my_home). The fixture member isn't linked (member: null); POST /fixture/home?state=unavailable makes
// it fail, for the pages' "Try again" (QA, 11 Dec), and ?state=unlinked puts it back.
let homeState = "unlinked";
const children = [];
let stopping = false;

function json(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(data));
}
const auth = createServer(async (request, response) => {
  const url = new URL(request.url, "http://127.0.0.1:3101");
  if (!url.pathname.startsWith("/fixture/")) requests++;
  if (request.method === "POST" && url.pathname === "/fixture/refresh-limit") { refreshLimited = url.searchParams.get("on") === "1"; return json(response, 200, { refreshLimited }); }
  if (request.method === "POST" && url.pathname === "/fixture/tv-people") { const n = url.searchParams.get("n"); tvPeople = n === null ? null : Number(n); return json(response, 200, { tvPeople }); }
  if (request.method === "GET" && url.pathname === "/fixture/stats") return json(response, 200, { refreshes, requests });
  if (request.method === "GET" && url.pathname === "/rest/v1/settings") {
    if (request.headers.apikey !== "fixture-secret-not-real") return json(response, 403, { code: "42501" });
    return json(response, 200, { timezone: "Australia/Sydney" });
  }
  // Joining Summer Survivor, as the signed-in member (the join screen calls it after the code).
  if (request.method === "GET" && url.pathname === "/fixture/joins") return json(response, 200, { joins });
  if (request.method === "POST" && url.pathname === "/fixture/recovery") { recoveryState = url.searchParams.get("state") ?? "not_linked"; recoveryLogs = 0; return json(response, 200, { recoveryState }); }
  if (request.method === "GET" && url.pathname === "/fixture/recovery") return json(response, 200, { recoveryState, recoveryLogs });
  if (request.method === "POST" && url.pathname === "/fixture/home") { homeState = url.searchParams.get("state") === "unavailable" ? "unavailable" : "unlinked"; return json(response, 200, { homeState }); }
  if (request.method === "POST" && url.pathname === "/rest/v1/rpc/my_home") {
    if (revoked || request.headers.authorization !== `Bearer ${token}`) return json(response, 401, { message: "Fixture session unavailable." });
    return homeState === "unavailable" ? json(response, 503, { message: "Fixture: Home is unavailable." }) : json(response, 200, { member: null });
  }
  if (request.method === "POST" && ["/rest/v1/rpc/my_recovery_today", "/rest/v1/rpc/recovery_log_today", "/rest/v1/rpc/recovery_undo_today"].includes(url.pathname)) {
    if (revoked || request.headers.authorization !== `Bearer ${token}`) return json(response, 401, { message: "Fixture session unavailable." });
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Melbourne" }).format(new Date());
    if (url.pathname.endsWith("/my_recovery_today")) return json(response, 200, recoveryState === "not_linked" ? { state: recoveryState } : { state: recoveryState, day });
    if (url.pathname.endsWith("/recovery_undo_today")) {
      if (recoveryState !== "logged") return json(response, 200, { result: recoveryState === "not_linked" ? "not_linked" : "none" });
      recoveryState = "open";
      return json(response, 200, { result: "removed", points: -25 });
    }
    if (recoveryState === "logged") return json(response, 200, { result: "already", day });
    if (recoveryState !== "open") return json(response, 200, { result: recoveryState });
    recoveryState = "logged";
    recoveryLogs++;
    return json(response, 200, { result: "logged", day, points: 25 });
  }
  if (request.method === "POST" && url.pathname === "/rest/v1/rpc/survivor_join") {
    if (revoked || request.headers.authorization !== `Bearer ${token}`) return json(response, 401, { message: "Fixture session unavailable." });
    joins++;
    return json(response, 200, { result: joins === 1 ? "joined" : "already" });
  }
  // The gym wall TV's read (server key only): sample people, as in the approved design.
  if (request.method === "POST" && url.pathname === "/rest/v1/rpc/tv_snapshot") {
    if (request.headers.apikey !== "fixture-secret-not-real") return json(response, 403, { code: "42501" });
    let text = "";
    for await (const chunk of request) text += chunk;
    return json(response, 200, tvSnapshot(JSON.parse(text).p_today));
  }
  if (request.method === "POST" && url.pathname === "/rest/v1/rpc/tv_photo_path") return json(response, 200, null);
  // Bring a friend v2's friend page (server key only): code K7MP2QRT is Sam's, anything else isn't a code; every form is stored.
  if (request.method === "POST" && url.pathname === "/rest/v1/rpc/referral_invite_target") {
    if (request.headers.apikey !== "fixture-secret-not-real") return json(response, 403, { code: "42501" });
    let text = "";
    for await (const chunk of request) text += chunk;
    return json(response, 200, JSON.parse(text).p_code === "K7MP2QRT" ? { firstName: "Sam" } : null);
  }
  if (request.method === "POST" && url.pathname === "/rest/v1/rpc/submit_referral_invite") {
    if (request.headers.apikey !== "fixture-secret-not-real") return json(response, 403, { code: "42501" });
    return json(response, 200, { result: "stored" });
  }
  if (request.method === "POST" && url.pathname === "/rest/v1/rpc/take_rate_limit") {
    if (request.headers.apikey !== "fixture-secret-not-real") return json(response, 403, { code: "42501" });
    return json(response, 200, true);
  }
  if (request.method === "POST" && url.pathname === "/auth/v1/otp") {
    let text = "";
    for await (const chunk of request) text += chunk;
    const body = JSON.parse(text);
    if (body.email !== user.email || body.code_challenge_method !== "s256" || !body.code_challenge) {
      return json(response, 400, { error: "fixture_invalid_request" });
    }
    challenge = body.code_challenge;
    consumed = false;
    codeIssued = true;
    return json(response, 200, {});
  }
  // Email code check. The fixture's code is 12345678 (8 digits, as the hosted project sends), valid once per request.
  if (request.method === "POST" && url.pathname === "/auth/v1/verify") {
    let text = "";
    for await (const chunk of request) text += chunk;
    const body = JSON.parse(text);
    if (!codeIssued || body.type !== "email" || body.email !== user.email || body.token !== "12345678") {
      return json(response, 403, { code: 403, error_code: "otp_expired", msg: "Fixture code is invalid or has expired." });
    }
    codeIssued = false;
    revoked = false;
    return json(response, 200, { access_token: token, refresh_token: "fixture-refresh-token", expires_in: 3600, token_type: "bearer", user });
  }
  if (request.method === "POST" && url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "pkce") {
    let text = "";
    for await (const chunk of request) text += chunk;
    const body = JSON.parse(text);
    const matches = typeof body.code_verifier === "string" && createHash("sha256").update(body.code_verifier).digest("base64url") === challenge;
    if (consumed || body.auth_code !== "fixture-pkce-code" || !matches) {
      return json(response, 400, { error: "invalid_grant", error_description: "Fixture code is invalid or expired." });
    }
    consumed = true;
    revoked = false;
    return json(response, 200, { access_token: token, refresh_token: "fixture-refresh-token", expires_in: 3600, token_type: "bearer", user });
  }
  if (request.method === "POST" && url.pathname === "/auth/v1/token" && url.searchParams.get("grant_type") === "refresh_token") {
    let text = "";
    for await (const chunk of request) text += chunk;
    if (refreshLimited) return json(response, 429, { code: "over_request_rate_limit", message: "Request rate limit reached" });
    if (revoked || JSON.parse(text).refresh_token !== "fixture-refresh-token") return json(response, 400, { message: "Fixture refresh rejected." });
    refreshes++;
    return json(response, 200, { access_token: token, refresh_token: "fixture-refresh-token", expires_in: 3600, token_type: "bearer", user });
  }
  if (request.method === "GET" && url.pathname === "/auth/v1/user") {
    return !revoked && request.headers.authorization === `Bearer ${token}`
      ? json(response, 200, user) : json(response, 401, { message: "Fixture session unavailable." });
  }
  if (request.method === "POST" && url.pathname === "/auth/v1/logout" && url.searchParams.get("scope") === "local") {
    revoked = true;
    response.writeHead(204); return response.end();
  }
  return json(response, 404, { message: "Fixture endpoint not implemented." });
});

function stop() {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (!child.pid) continue;
    if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    else child.kill("SIGTERM");
  }
  auth.close();
}
process.once("SIGTERM", () => { stop(); process.exit(0); });
process.once("SIGINT", () => { stop(); process.exit(0); });
process.once("exit", stop);

function start(port, extraEnv) {
  const child = spawn(process.execPath, [next, "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    stdio: "inherit", windowsHide: true, env: { ...process.env, ...extraEnv },
  });
  children.push(child);
  child.once("exit", (code) => { if (code) process.exit(code); });
}
await new Promise((resolve) => auth.listen(3101, "127.0.0.1", resolve));
start(3100, { TV_DISPLAY_KEY: "fixture-tv-display-key-not-real-0123456789" });
