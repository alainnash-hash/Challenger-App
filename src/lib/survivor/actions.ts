import "server-only";

import { z } from "zod";
import { getAuthEnv } from "@/lib/auth/env";
import { privateAuthResponse } from "@/lib/auth/http";
import { isSameOriginPost } from "@/lib/domain/auth";
import { recordSecurityEvent } from "@/lib/security/events";
import { takeRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";

// Member actions for Summer Survivor and Community: plain form POSTs, so they
// work without JavaScript. Each is one database function that checks the
// season, dates and caps and awards points in one step (migration
// 20261204150000). Order: same origin, signed in, valid fields, rate limit,
// then the function; always back to a fixed page with the outcome.
const uuid = z.uuid();
const field = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value : undefined;
};

// rename: what an outcome is called for this action (a done workout isn't a done mission).
// run: an action that is a plain update of the member's own row (RLS limits it
// to them, and the column grant to the fields members may change), not a function.
type Client = Awaited<ReturnType<typeof createClient>>;
type Action = {
  back: "/" | "/missions" | "/community" | "/rewards"; args: (form: FormData) => Record<string, unknown> | null; rename?: Record<string, string>;
} & ({ fn: string; run?: never } | { fn?: never; run: (client: Client, userId: string, args: Record<string, unknown>) => Promise<string> });
const actions: Record<string, Record<string, Action>> = {
  survivor: {
    // Joining puts a member on the board unless they say not to (Nash, 10 Dec: "just switch to default show and they
    // can hide"). The join forms ask "Show me on the gym board & TV", pre-ticked: board_asked says the form asked,
    // board=1 is the tick; a form that didn't ask shows them. Only a new join sets it; someone already in stays as
    // they are. Staff never show whatever it says (member_competes). If setting it fails they are still joined, and
    // Community's own switch changes it.
    join: { back: "/", args: (form) => {
      const board = field(form, "board");
      if (board !== undefined && board !== "1") return null;
      return { board: field(form, "board_asked") === "1" ? board === "1" : true };
    }, run: async (client, userId, { board }) => {
      const { data, error } = await client.rpc("survivor_join");
      const result = !error && data && typeof data === "object" ? (data as { result?: unknown }).result : undefined;
      if (typeof result !== "string") return "unavailable";
      if (result === "joined" && typeof board === "boolean") {
        try { await client.from("members").update({ show_on_leaderboard: board }).eq("auth_user_id", userId).eq("status", "active").select("id"); }
        catch { /* joined all the same */ }
      }
      return result;
    } },
    "gym-mission": { fn: "survivor_mark_gym_mission", back: "/missions", args: (form) => {
      const mission = uuid.safeParse(field(form, "mission"));
      return mission.success ? { p_mission: mission.data } : null;
    } },
    // Evan's weekly challenges (migration 20261206020000). Week 1's row time comes
    // as minutes and seconds; the database checks the week, the proof and the
    // same-day door scan, and keeps the time between 30 seconds and 2 hours.
    challenge: { fn: "survivor_complete_challenge", back: "/missions", rename: { done: "challenge_done" }, args: (form) => {
      const mission = uuid.safeParse(field(form, "mission"));
      if (!mission.success) return null;
      const rawMinutes = field(form, "minutes");
      const rawSeconds = field(form, "seconds");
      if (rawMinutes === undefined && rawSeconds === undefined) return { p_mission: mission.data };
      const minutes = z.coerce.number().int().min(0).max(120).safeParse(rawMinutes || "0");
      const seconds = z.coerce.number().int().min(0).max(59).safeParse(rawSeconds || "0");
      if (!minutes.success || !seconds.success) return null;
      const total = minutes.data * 60 + seconds.data;
      return total >= 30 && total <= 7200 ? { p_mission: mission.data, p_seconds: total } : null;
    } },
    holiday: { fn: "survivor_set_holiday", back: "/missions", args: (form) => {
      const on = field(form, "on");
      return on === "1" || on === "0" ? { p_on: on === "1" } : null;
    } },
    // Timed away workouts (migration 20261205200000): the server holds the start
    // time; finishing counts only after 20 minutes (Nash, 4 Dec).
    "workout-start": { fn: "survivor_start_workout", back: "/", args: (form) => {
      const workout = z.enum(["run", "walk", "swim", "ride", "home", "other"]).safeParse(field(form, "workout"));
      return workout.success ? { p_workout: workout.data } : null;
    } },
    "workout-finish": { fn: "survivor_finish_workout", back: "/", args: () => ({}) },
    "workout-cancel": { fn: "survivor_cancel_workout", back: "/", args: () => ({}) },
    share: { fn: "survivor_claim_share", back: "/missions", args: () => ({}) },
    // The member's three 2027 Game Plan goals (fields goal1, goal2, goal3), private to them and the coaches.
    "game-plan": { fn: "survivor_set_game_plan", back: "/missions", args: (form) => {
      const goals = ["goal1", "goal2", "goal3"].map((name) => z.string().trim().min(1).max(140).safeParse(field(form, name)));
      return goals.every((goal) => goal.success) ? { p_goals: goals.map((goal) => goal.data) } : null;
    } },
    workout: { fn: "complete_workout", back: "/missions", rename: { done: "workout_done" }, args: (form) => {
      const workout = uuid.safeParse(field(form, "workout"));
      return workout.success ? { p_workout: workout.data } : null;
    } },
    // Bring a friend (Nash, 15 Dec): the member names a friend; staff tick it off later. Its own name for the cap.
    refer: { fn: "refer_friend", back: "/rewards", rename: { limit: "referral_limit" }, args: (form) => {
      const name = z.string().trim().min(1).max(60).safeParse(field(form, "name"));
      return name.success ? { p_name: name.data } : null;
    } },
  },
  community: {
    post: { fn: "community_post", back: "/community", args: (form) => {
      const body = z.string().trim().min(1).max(500).safeParse(field(form, "body"));
      const rawMission = field(form, "mission");
      const mission = rawMission ? uuid.safeParse(rawMission) : null;
      if (!body.success || (mission && !mission.success)) return null;
      return { p_body: body.data, ...(mission?.success ? { p_mission: mission.data } : {}) };
    } },
    // Its own names: "on"/"off" are holiday mode's, and showed its notice.
    "high-five": { fn: "community_high_five", back: "/community", rename: { on: "high_fived", off: "high_five_removed" }, args: (form) => {
      const post = uuid.safeParse(field(form, "post"));
      return post.success ? { p_post: post.data } : null;
    } },
    reply: { fn: "community_reply", back: "/community", args: (form) => {
      const post = uuid.safeParse(field(form, "post"));
      const body = z.string().trim().min(1).max(300).safeParse(field(form, "body"));
      return post.success && body.success ? { p_post: post.data, p_body: body.data } : null;
    } },
    "delete-reply": { fn: "community_delete_reply", back: "/community", args: (form) => {
      const reply = uuid.safeParse(field(form, "reply"));
      return reply.success ? { p_reply: reply.data } : null;
    } },
    delete: { fn: "community_delete_post", back: "/community", args: (form) => {
      const post = uuid.safeParse(field(form, "post"));
      return post.success ? { p_post: post.data } : null;
    } },
    // Show me on the leaderboard, or hide me (joining shows them unless they untick it).
    board: { back: "/community", args: (form) => {
      const show = field(form, "show");
      return show === "1" || show === "0" ? { show: show === "1" } : null;
    }, run: async (client, userId, { show }) => {
      const { data, error } = await client.from("members").update({ show_on_leaderboard: show === true })
        .eq("auth_user_id", userId).eq("status", "active").select("id");
      if (error) return "unavailable";
      if (!data || data.length === 0) return "not_linked";
      return show === true ? "board_on" : "board_off";
    } },
  },
};

const MAX_BYTES = 4096;
const outcomes = new Set(["joined", "already", "not_running", "not_linked", "not_current", "done", "not_joined", "not_this_week", "not_gym",
  "posted", "replied", "workout_done", "invalid", "on", "off", "high_fived", "high_five_removed", "deleted", "not_found", "limit", "in_use", "logged", "holiday_off", "on_holiday", "claimed", "unavailable", "limited", "board_on", "board_off",
  "started", "already_started", "too_short", "expired", "not_started", "cancelled", "challenge_done", "needs_scan", "staff_only", "not_challenge", "saved", "referred", "referral_limit"]);

// The actions that pay points for a claim (story share, gym mission, coach
// workout, away workout), and the answers that mean the claim was refused.
const claimActions = new Set(["survivor/share", "survivor/gym-mission", "survivor/workout", "survivor/workout-finish"]);
const refusedClaims = new Set(["not_linked", "not_current", "invalid"]);

// A plain form gets a redirect back to its page; the app's own scripts ask for
// JSON (Accept: application/json) and update the screen without a reload
// (Nash, 4 Dec: "does the whole page need to refresh").
// Per request, never shared: two members' requests can run at the same time.
const replier = (wantsJson: boolean) => (path: string, outcome: string) => {
  const known = outcomes.has(outcome) ? outcome : "unavailable";
  return privateAuthResponse(wantsJson ? Response.json({ outcome: known }) : new Response(null, {
    status: 303, headers: { Location: `${path}?survivor=${known}` },
  }));
};

export async function runMemberAction(request: Request, area: "survivor" | "community", name: string): Promise<Response> {
  const wantsJson = (request.headers.get("accept") ?? "").includes("application/json");
  const back = replier(wantsJson);
  const action = actions[area]?.[name];
  if (!action || !Object.hasOwn(actions[area]!, name)) return privateAuthResponse(new Response(null, { status: 404 }));

  let siteUrl: string | undefined;
  try { siteUrl = getAuthEnv().siteUrl; } catch { /* fail closed below */ }
  if (!siteUrl || !isSameOriginPost(request.headers.get("origin"), siteUrl)) {
    return privateAuthResponse(Response.json({ error: "Use the app to do this." }, { status: 403 }));
  }

  try {
    const client = await createClient();
    const { data, error } = await client.auth.getUser();
    if (error || !data.user) {
      return privateAuthResponse(wantsJson ? Response.json({ outcome: "signed_out" }, { status: 401 })
        : new Response(null, { status: 303, headers: { Location: "/join" } }));
    }

    if (Number(request.headers.get("content-length") ?? 0) > MAX_BYTES) return back(action.back, "invalid");
    let form: FormData;
    try { form = await request.formData(); } catch { return back(action.back, "invalid"); }
    const args = action.args(form);
    if (!args) return back(action.back, "invalid");

    const limit = await takeRateLimit("member-action", data.user.id, 30, 60);
    if (limit === "limited") recordSecurityEvent(request, "member_limited", { userId: data.user.id, detail: "member-action" });
    if (limit !== "ok") return back(action.back, limit === "limited" ? "limited" : "unavailable");

    if (action.run) return back(action.back, await action.run(client, data.user.id, args));
    // The function name comes from the fixed table above, never from the request.
    const rpc = client.rpc.bind(client) as unknown as (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
    const result = await rpc(action.fn, args);
    if (result.error || !result.data || typeof result.data !== "object") return back(action.back, "unavailable");
    const reply = result.data as { result?: unknown; mission?: unknown };
    // A deleted post's photo files were queued by the database; clear them now (best effort, the daily run is the backstop).
    if (action.fn === "community_delete_post" && reply.result === "deleted") {
      try { await (await import("@/lib/photos/purge")).drainPhotoQueueQuietly(); } catch { /* the daily run picks it up */ }
    }
    // A post that completed (or tried) a mission reports the mission outcome.
    const outcome = typeof reply.mission === "string" ? reply.mission : reply.result;
    // Security Watch RW9: a refused claim, from the answer the function gave
    // (the functions that pay points are not changed).
    if (claimActions.has(`${area}/${name}`) && typeof outcome === "string" && refusedClaims.has(outcome)) {
      recordSecurityEvent(request, "claim_refused", { userId: data.user.id, detail: outcome });
    }
    return back(action.back, typeof outcome === "string" ? action.rename?.[outcome] ?? outcome : "unavailable");
  } catch {
    return back(action.back, "unavailable");
  }
}
