import "server-only";

import type { Json } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { standingRows, type LeaderboardSeason } from "./leaderboard";
import type { SignupInputs } from "./signups";
import type { StreakInput } from "./streaks";
import type { OverviewRows } from "./survivor-overview";
import type { RecoveryLogRow } from "./recovery-logs";

// Database side of the staff dashboard's admin API, with the server key.
export type QueueEntry = { id: string; email: string; firstName?: string; issue: string; checkedAt: string | null; createdAt: string };
export type Actor = { staffId: string; name: string };
export type LinkedMember = { id: string; emailMasked: string; linkedAt: string | null };

// "sam@example.test" → "s***@example.test": enough for reception to recognise
// the account, never the whole address.
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at <= 0) return "***";
  return `${email[0]}***${email.slice(at)}`;
}

const resultOf = (data: unknown) => (data && typeof data === "object" && typeof (data as { result?: unknown }).result === "string" ? (data as { result: string }).result : "unavailable");

export function adminStore(admin = createAdminClient()) {
  const check = <T>({ data, error }: { data: T; error: unknown }) => { if (error) throw error; return data; };
  return {
    // Members sent to reception, newest first. Only the sign-in email and a
    // first name the member typed themselves (their nickname); nothing else.
    async linkQueue(): Promise<QueueEntry[]> {
      const rows = check(await admin.from("members").select("id, email, nickname, link_issue, link_checked_at, created_at")
        // Only cases reception can act on; a gym outage isn't one (L1).
        .neq("status", "active").in("link_issue", ["none", "several", "inactive"]).order("link_checked_at", { ascending: false }).limit(200)) ?? [];
      return rows.map((row) => ({
        id: row.id, email: row.email, issue: row.link_issue as string, checkedAt: row.link_checked_at, createdAt: row.created_at,
        ...(row.nickname ? { firstName: row.nickname } : {}),
      }));
    },
    // The active Rewards account linked to a gym member number, so reception
    // can undo a wrong link knowing only the number. The number is already
    // checked to be letters, digits and dashes, so ilike has no wildcards in
    // it: it is a case-insensitive exact match. "several" if more than one
    // account somehow holds it (claim_member_number should prevent that).
    async linkedMember(memberNumber: string): Promise<LinkedMember | "several" | null> {
      const rows = check(await admin.from("members").select("id, email, linked_at, entitlements_updated_at")
        .eq("status", "active").ilike("clubfit_member_id", memberNumber).limit(2)) ?? [];
      if (rows.length > 1) return "several";
      const row = rows[0];
      // linked_at is written once, when the link is saved (Jimmy, 4 Dec). Links
      // made after the migration but before this code shipped have none: their
      // snapshot time is the link time, since nothing else had moved it yet.
      return row ? { id: row.id, emailMasked: maskEmail(row.email), linkedAt: row.linked_at ?? row.entitlements_updated_at } : null;
    },
    // A separate read so this count can be unavailable without hiding season progress.
    async rewardsSignedInCount(): Promise<number | null> {
      const { data, error } = await admin.rpc("rewards_signed_in_count").abortSignal(AbortSignal.timeout(1200));
      return !error && typeof data === "number" && Number.isSafeInteger(data) && data >= 0 ? data : null;
    },
    // The Sign-ups list (brief B, 10 Dec): every login from the Auth admin API, then the member rows, the season and its
    // joiners. No migration: the server key already reads all of these.
    async signupInputs(today: string): Promise<SignupInputs> {
      const users: SignupInputs["users"] = [];
      for (let page = 1; page <= 50; page++) {
        const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
        if (error) throw error;
        users.push(...data.users.map((user) => ({ id: user.id, email: user.email ?? null, createdAt: new Date(user.created_at).toISOString(),
          lastSignInAt: user.last_sign_in_at ? new Date(user.last_sign_in_at).toISOString() : null })));
        if (data.users.length < 1000) break;
      }
      const [members, season, listed] = await Promise.all([
        admin.from("members").select("id, auth_user_id, clubfit_member_id, linked_at, entitlements").not("auth_user_id", "is", null).limit(10000),
        admin.from("seasons").select("id, name").gte("ends_on", today).order("starts_on").limit(1).maybeSingle(),
        admin.from("non_competitors").select("member_number"),
      ]).then(([a, b, c]) => [check(a) ?? [], check(b), check(c) ?? []] as const);
      const joined = season ? check(await admin.from("season_members").select("member_id, joined_at").eq("season_id", season.id).limit(10000)) ?? [] : [];
      return {
        season,
        users,
        members: members.map((row) => ({ id: row.id, authUserId: row.auth_user_id!, memberNumber: row.clubfit_member_id,
          linkedAt: row.linked_at ? new Date(row.linked_at).toISOString() : null,
          staff: (row.entitlements as { member_class?: unknown } | null)?.member_class === "staff" })),
        joined: joined.map((row) => ({ memberId: row.member_id, joinedAt: new Date(row.joined_at).toISOString() })),
        nonCompetitors: listed.map((row) => row.member_number),
      };
    },
    // Everything the Survivor overview needs, for linked and joined members of
    // the running (or next) season. Reads only; the server key bypasses RLS.
    async survivorOverviewRows(today: string): Promise<OverviewRows> {
      const season = check(await admin.from("seasons").select("id, name, opens_on, starts_on, ends_on, target_sessions, target_points, singlet_order_cutoff")
        .gte("ends_on", today).order("starts_on").limit(1).maybeSingle());
      const empty: OverviewRows = { season: null, members: [], days: [], away: [], completions: [], gymMissionIds: [], holidayWeeks: [] };
      if (!season) return empty;
      const joined = check(await admin.from("season_members").select("member_id, joined_at, singlet_size, members!inner(clubfit_member_id, status, entitlements)")
        .eq("season_id", season.id).eq("members.status", "active").not("members.clubfit_member_id", "is", null).limit(5000)) ?? [];
      // Staff and the not-competing list never earn the singlet (Nash, 8 Dec): the same rule as member_competes().
      const listed = new Set((check(await admin.from("non_competitors").select("member_number")) ?? []).map((row) => row.member_number));
      const members = joined.map((row) => {
        const person = row.members as { clubfit_member_id: string | null; entitlements: unknown };
        const number = person.clubfit_member_id ?? "";
        const staff = (person.entitlements as { member_class?: unknown } | null)?.member_class === "staff";
        return { id: row.member_id, memberNumber: number, joinedAt: new Date(row.joined_at).toISOString(), singletSize: row.singlet_size,
          ...(staff || listed.has(number.toUpperCase()) ? { coach: true } : {}) };
      })
        .filter((member) => member.memberNumber !== "");
      if (members.length === 0) return { ...empty, season };
      const ids = members.map((member) => member.id);
      const opens = season.opens_on ?? season.starts_on;
      // Season points count from week 1, like the board (the pre-season never counts).
      const pointsTo = today < season.ends_on ? today : season.ends_on;
      const [days, away, completions, missions, holiday, publicPoints, ownPoints] = await Promise.all([
        admin.from("attendance_days").select("member_id, local_date, kinds").in("member_id", ids).gte("local_date", opens).lte("local_date", season.ends_on).limit(50000),
        admin.from("away_workouts").select("member_id, local_date").in("member_id", ids).gte("local_date", opens).limit(50000),
        admin.from("mission_completions").select("member_id, mission_id, completed_on").in("member_id", ids).limit(50000),
        admin.from("season_missions").select("id, place").eq("season_id", season.id),
        admin.from("holiday_weeks").select("member_id, week_start").eq("season_id", season.id).in("member_id", ids),
        admin.rpc("ledger_points", { p_from: season.starts_on, p_to: pointsTo, p_public: true, p_weekly: false }),
        admin.rpc("ledger_points", { p_from: season.starts_on, p_to: pointsTo, p_public: false, p_weekly: false }),
      ]);
      return {
        season, members,
        days: check(days) ?? [], away: check(away) ?? [], completions: check(completions) ?? [],
        gymMissionIds: (check(missions) ?? []).filter((mission) => mission.place === "gym").map((mission) => mission.id),
        holidayWeeks: check(holiday) ?? [],
        publicPoints: check(publicPoints) ?? [], ownPoints: check(ownPoints) ?? [],
      };
    },
    // Recent Community posts for moderation, hidden ones included and flagged.
    // The member number tells staff who wrote it; no emails.
    async communityPosts(limit: number) {
      const rows = check(await admin.from("community_posts")
        .select("id, body, created_at, hidden_at, members!community_posts_member_id_fkey(clubfit_member_id, nickname, first_name), season_missions(title), high_fives(count), community_photos(photo_id, alt, status)")
        .order("created_at", { ascending: false }).limit(limit)) ?? [];
      // Each post's comments, hidden ones included and flagged (Jimmy, 4 Dec):
      // the latest 20 per post, oldest first, and how many there are in all.
      type Person = { clubfit_member_id: string | null; nickname: string | null; first_name: string | null } | null;
      const name = (person: Person) => person?.nickname?.trim() || person?.first_name?.trim() || "Member";
      const replies = rows.length === 0 ? [] : check(await admin.from("community_replies")
        .select("id, post_id, body, created_at, hidden_at, members(clubfit_member_id, nickname, first_name)")
        .in("post_id", rows.map((row) => row.id)).order("created_at", { ascending: false }).limit(5000)) ?? [];
      const byPost = new Map<string, typeof replies>();
      for (const reply of replies) byPost.set(reply.post_id, [...(byPost.get(reply.post_id) ?? []), reply]);
      return rows.map((row) => {
        const member = row.members as Person;
        const mission = row.season_missions as { title: string } | null;
        const fives = row.high_fives as { count: number }[] | null;
        // One photo per post. Staff see it whatever its state, hidden posts included.
        type Photo = { photo_id: string; alt: string; status: string };
        const photoRow = row.community_photos as unknown as Photo | Photo[] | null;
        const photo = Array.isArray(photoRow) ? photoRow[0] : photoRow;
        const comments = byPost.get(row.id) ?? [];
        return {
          id: row.id,
          memberNumber: member?.clubfit_member_id ?? null,
          displayName: name(member),
          createdAt: new Date(row.created_at).toISOString(),
          body: row.body,
          ...(mission?.title ? { missionTitle: mission.title } : {}),
          highFives: fives?.[0]?.count ?? 0,
          hidden: row.hidden_at !== null,
          photo: photo ? { id: photo.photo_id, alt: photo.alt, state: photo.status === "held" ? "held" as const : "live" as const } : null,
          replyCount: comments.length,
          replies: comments.slice(0, 20).reverse().map((reply) => {
            const author = reply.members as Person;
            return { id: reply.id, memberNumber: author?.clubfit_member_id ?? null, displayName: name(author),
              createdAt: new Date(reply.created_at).toISOString(), body: reply.body, hidden: reply.hidden_at !== null };
          }),
        };
      });
    },
    // Who wrote a comment and whether it is already hidden; null when there is no such comment.
    async replyForHide(replyId: string): Promise<{ memberId: string; hidden: boolean } | null> {
      const row = check(await admin.from("community_replies").select("member_id, hidden_at").eq("id", replyId).maybeSingle());
      return row ? { memberId: row.member_id, hidden: row.hidden_at !== null } : null;
    },
    async hideReply(replyId: string, staffName: string): Promise<string> {
      return resultOf(check(await admin.rpc("community_hide_reply", { p_reply: replyId, p_staff: staffName })));
    },
    // Who wrote a post and whether it is already hidden; null when there is no such post.
    async postForHide(postId: string): Promise<{ memberId: string; hidden: boolean } | null> {
      const row = check(await admin.from("community_posts").select("member_id, hidden_at").eq("id", postId).maybeSingle());
      return row ? { memberId: row.member_id, hidden: row.hidden_at !== null } : null;
    },
    async hidePost(postId: string, staffName: string): Promise<string> {
      return resultOf(check(await admin.rpc("community_hide_post", { p_post: postId, p_staff: staffName })));
    },
    // The running (or next) season's live missions, with how many members did each.
    async missions(today: string) {
      const season = check(await admin.from("seasons").select("id, name, opens_on, starts_on, ends_on, target_sessions, mission_points")
        .gte("ends_on", today).order("starts_on").limit(1).maybeSingle());
      if (!season) return null;
      const missions = check(await admin.from("season_missions").select("id, unlocks_on, title, body, place, points, proof")
        .eq("season_id", season.id).is("archived_at", null).order("unlocks_on")) ?? [];
      const done = missions.length === 0 ? [] : check(await admin.from("mission_completions").select("mission_id")
        .in("mission_id", missions.map((mission) => mission.id)).limit(100000)) ?? [];
      const counts = new Map<string, number>();
      for (const row of done) counts.set(row.mission_id, (counts.get(row.mission_id) ?? 0) + 1);
      return {
        season,
        missions: missions.map((mission) => {
          const completions = counts.get(mission.id) ?? 0;
          return {
            id: mission.id, weekStart: mission.unlocks_on, title: mission.title, description: mission.body,
            // A challenge stays a challenge when edited (admin_mission_save); proof says how members do it.
            place: mission.place as "app" | "gym" | "challenge", proof: mission.proof ?? null,
            points: mission.points ?? season.mission_points, completions, editable: completions === 0,
          };
        }),
      };
    },
    async saveMission(id: string | null, mission: { weekStart: string; title: string; description: string; place: "app" | "gym"; points: number }) {
      const data = check(await admin.rpc("admin_mission_save", {
        // The generated types can't say these arguments take null; the functions do.
        p_id: id as string, p_week_start: mission.weekStart, p_title: mission.title, p_body: mission.description, p_place: mission.place, p_points: mission.points,
      })) as { result?: string; id?: string } | null;
      return { result: data?.result ?? "unavailable", id: data?.id };
    },
    // Story and recipe shares for staff review, newest first, and how many still wait for a look.
    // kind and recipeTitle are the two fields added for recipe shares; a function that predates
    // them (the code can deploy before the migration) answers as story shares.
    async shareClaims(state: "new" | "all", limit: number) {
      const rows = check(await admin.rpc("admin_share_claims", { p_state: state, p_limit: limit })) ?? [];
      return rows.map((row) => ({
        id: row.id, memberNumber: row.member_number, weekStart: row.week_start, claimedAt: new Date(row.claimed_at).toISOString(), points: row.points,
        reviewState: row.review_state, reviewedAt: row.reviewed_at === null ? null : new Date(row.reviewed_at).toISOString(),
        reviewedBy: row.reviewed_by, reviewNote: row.review_note,
        kind: row.kind === "recipe" ? "recipe" as const : "story" as const, recipeTitle: row.recipe_title ?? null,
      }));
    },
    async shareNewCount(): Promise<number> {
      return Number(check(await admin.rpc("admin_share_new_count")) ?? 0);
    },
    // Mark a share Seen or take its points back. The request id is claimed inside the
    // function, in the same transaction as the work, so a repeat gets the first answer.
    async reviewShare(review: { id: string; action: "seen" | "reverse"; note: string | null; actor: string; requestId: string }) {
      const data = check(await admin.rpc("admin_share_review", {
        // The generated types can't say the note takes null; the function does.
        p_id: review.id, p_action: review.action, p_note: review.note as string, p_actor: review.actor, p_request_id: review.requestId,
      })) as { result?: string; id?: string; review_state?: string; points_reversed?: number } | null;
      return { result: data?.result ?? "unavailable", id: data?.id, reviewState: data?.review_state, pointsReversed: data?.points_reversed ?? 0 };
    },
    async archiveMission(id: string): Promise<string> {
      return resultOf(check(await admin.rpc("admin_mission_archive", { p_id: id })));
    },
    async createWorkout(workout: { title: string; coachName: string; note: string | null; dueOn: string; points: number; exercises: { name: string; detail?: string }[]; memberNumbers: string[] | null; all: boolean; staffName: string }) {
      const data = check(await admin.rpc("admin_workout_create", {
        p_title: workout.title, p_coach: workout.coachName, p_note: workout.note as string, p_due: workout.dueOn, p_points: workout.points,
        p_exercises: workout.exercises as unknown as Json, p_member_numbers: workout.memberNumbers as string[], p_all: workout.all, p_staff: workout.staffName,
      })) as { result?: string; id?: string; assigned?: number; not_found?: string[]; not_current?: string[] } | null;
      return { result: data?.result ?? "unavailable", id: data?.id, assigned: data?.assigned ?? 0, notFound: data?.not_found ?? [], notCurrent: data?.not_current ?? [] };
    },
    // Live workouts for the dashboard list: titles and counts only, never the coach's note.
    async workouts() {
      const rows = check(await admin.from("workouts").select("id, title, coach_name, due_on, points, workout_assignments(completed_at)")
        .is("archived_at", null).order("due_on", { ascending: false }).limit(200)) ?? [];
      return rows.map((row) => {
        const assignments = (row.workout_assignments as unknown as { completed_at: string | null }[] | null) ?? [];
        return { id: row.id, title: row.title, coachName: row.coach_name, dueOn: row.due_on, points: row.points,
          assigned: assignments.length, completed: assignments.filter((assignment) => assignment.completed_at !== null).length };
      });
    },
    async archiveWorkout(id: string): Promise<string> {
      return resultOf(check(await admin.rpc("admin_workout_archive", { p_id: id })));
    },
    // Community photos, for staff: where a photo's file is (any state), delete it now (the post's words stay),
    // or let a held one go live.
    async photoPath(photoId: string): Promise<string | null> {
      return check(await admin.rpc("admin_photo_path", { p_photo: photoId }))?.[0]?.path ?? null;
    },
    async deletePhoto(photoId: string, staffName: string): Promise<string> {
      return resultOf(check(await admin.rpc("admin_photo_delete", { p_photo: photoId, p_staff: staffName })));
    },
    async approvePhoto(photoId: string, staffName: string): Promise<string> {
      return resultOf(check(await admin.rpc("admin_photo_approve", { p_photo: photoId, p_staff: staffName })));
    },
    // Earned rewards (streak milestones and the community goal) for reception to hand over: newest first,
    // the gym member number only (never a name or an email). Only the two reward kinds are ever passed on, so
    // nothing else the database may one day hold (a bonus mission, anything clinical) can reach the dashboard.
    async memberRewards(state: "waiting" | "all", limit: number) {
      const rows = check(await admin.rpc("admin_member_rewards", { p_state: state, p_limit: limit })) ?? [];
      return rows.filter((row) => row.kind === "streak" || row.kind === "goal").map((row) => ({
        id: row.id, memberNumber: row.member_number, kind: row.kind as "streak" | "goal", ref: row.ref, reward: row.reward,
        earnedAt: new Date(row.earned_at).toISOString(), givenAt: row.given_at === null ? null : new Date(row.given_at).toISOString(), givenBy: row.given_by,
      }));
    },
    // A reward's kind ('streak' | 'goal'), or null when there is no such reward: held streak rewards are refused before handing over.
    async rewardKind(id: string): Promise<string | null> {
      const row = check(await admin.from("member_rewards").select("kind").eq("id", id).maybeSingle()) as { kind: string } | null;
      return row?.kind ?? null;
    },
    // 'given' | 'already' | 'not_found' | 'invalid'
    async rewardGiven(id: string, staffName: string): Promise<string> {
      return resultOf(check(await admin.rpc("admin_reward_given", { p_id: id, p_staff: staffName })));
    },
    // A month's goal and the gym's check-ins so far; month defaults to this month. target, reward and minVisits are
    // null until a goal is set.
    async communityGoal(month?: string) {
      const data = check(await admin.rpc("admin_community_goal", month ? { p_month: month } : {})) as
        { result?: string; month?: string; target?: number | null; reward?: string | null; min_visits?: number | null; current?: number; settled?: boolean } | null;
      if (!data || data.result !== "ok" || typeof data.month !== "string") return null;
      return { month: data.month, target: data.target ?? null, reward: data.reward ?? null, minVisits: data.min_visits ?? null, current: data.current ?? 0, settled: data.settled === true };
    },
    // 'saved' | 'settled' | 'invalid'
    async setCommunityGoal(goal: { month: string; target: number; reward: string; minVisits: number }): Promise<string> {
      return resultOf(check(await admin.rpc("admin_set_community_goal", { p_month: goal.month, p_target: goal.target, p_reward: goal.reward, p_min_visits: goal.minVisits })));
    },
    // Profile (Nash, 7 Dec). reset | not_found, and removed | none | not_found.
    async resetDisplayName(memberNumber: string, staffName: string): Promise<string> {
      return resultOf(check(await admin.rpc("admin_reset_display_name", { p_member_number: memberNumber, p_staff: staffName })));
    },
    async removeProfilePhoto(memberNumber: string): Promise<string> {
      return resultOf(check(await admin.rpc("admin_remove_profile_photo", { p_member_number: memberNumber })));
    },
    // Members' own recovery room logs for the sync, by change number (migration 20261211010000). Read-only.
    async recoveryLogs(since: number, limit: number): Promise<RecoveryLogRow[]> {
      return check(await admin.from("recovery_logs").select("id, seq, member, day, source, created_at, removed_at, removed_by")
        .gt("seq", since).order("seq", { ascending: true }).limit(limit)) ?? [];
    },
    // Staff undo a member's QR or app log. removed | none | not_found
    async removeRecoveryLog(memberNumber: string, day: string): Promise<string> {
      return resultOf(check(await admin.rpc("admin_recovery_remove", { p_member_number: memberNumber, p_day: day })));
    },
    // Bring a friend v2 (20261217020000). The friend's page: who sent the link (null: unknown code, a member who
    // isn't active, or switched off). firstName is null when the gym has no first name for the member.
    async referralTarget(code: string): Promise<{ firstName: string | null } | null> {
      const data = check(await admin.rpc("referral_invite_target", { p_code: code })) as { firstName?: unknown } | null;
      if (!data || typeof data !== "object") return null;
      const firstName = typeof data.firstName === "string" && data.firstName.trim() ? data.firstName.trim() : null;
      return { firstName };
    },
    // The sync's pull: invites in one state (new | lead_created), oldest first, after the given invite. Read-only.
    async referralInvites(state: "new" | "lead_created", limit: number, after: string | null): Promise<unknown[]> {
      const rows = check(await admin.rpc("admin_referral_invites", { p_state: state, p_limit: limit, p_after: after }));
      return Array.isArray(rows) ? rows : [];
    },
    // done | already | not_found | invalid | wrong_state | taken | expired
    async referralInviteStep(id: string, step: string, memberNumber: string | null, joinedOn: string | null, actorName: string): Promise<string> {
      return resultOf(check(await admin.rpc("admin_referral_invite_step", { p_id: id, p_step: step, p_member_number: memberNumber, p_joined_on: joinedOn, p_actor: actorName })));
    },
    // Staff: members whose friend joined (due: the gym's free session not yet handed over). Member numbers and first names only.
    async referralRewards(state: "due" | "all", limit: number): Promise<unknown[]> {
      const rows = check(await admin.rpc("admin_referral_rewards", { p_state: state, p_limit: limit }));
      return Array.isArray(rows) ? rows : [];
    },
    // done | already | not_found | invalid | not_joined
    async referralRewardStep(id: string, step: string, staffName: string): Promise<string> {
      return resultOf(check(await admin.rpc("admin_referral_reward_step", { p_id: id, p_step: step, p_staff: staffName })));
    },
    // The daily clean-up: invites still waiting after their last day close and lose the friend's last name, email and
    // mobile. How many closed.
    async closeExpiredReferralInvites(): Promise<number> {
      const closed = check(await admin.rpc("close_expired_referral_invites"));
      return typeof closed === "number" ? closed : 0;
    },
    // stored | duplicate | self | unknown | off | invalid
    async submitReferralInvite(invite: { code: string; firstName: string; lastName: string; email: string; mobile: string }): Promise<string> {
      return resultOf(check(await admin.rpc("submit_referral_invite", {
        p_code: invite.code, p_first: invite.firstName, p_last: invite.lastName, p_email: invite.email, p_mobile: invite.mobile,
      })));
    },
    // not_competing | competes | staff_plan (a staff plan always keeps them out).
    async setCompetes(memberNumber: string, competes: boolean, staffName: string): Promise<string> {
      return resultOf(check(await admin.rpc("admin_set_competes", { p_member_number: memberNumber, p_competes: competes, p_staff: staffName })));
    },
    // Staff-ticked challenges (Bring the Fam, 2027 Game Plan). done | already | not_found | not_challenge | invalid,
    // and not_joined | not_current | not_open.
    async challengeComplete(mission: string, memberNumber: string, staffName: string, note: string | null): Promise<string> {
      return resultOf(check(await admin.rpc("admin_challenge_complete", {
        p_mission: mission, p_member_number: memberNumber, p_staff: staffName,
        // The generated types can't say the note takes null; the function does.
        p_note: note as string,
      })));
    },
    // +150 for a guest who joined. done | already | not_found | invalid | closed, and not_joined | not_current.
    async famSignupBonus(memberNumber: string, guestMemberNumber: string, staffName: string): Promise<string> {
      return resultOf(check(await admin.rpc("admin_fam_signup_bonus", { p_member_number: memberNumber, p_guest_member_number: guestMemberNumber, p_staff: staffName })));
    },
    // Who is done or waiting for one challenge week (the current week when week is null), by gym member number only.
    async challengeWeek(week: number | null, state: "waiting" | "done" | "all", limit: number) {
      const data = check(await admin.rpc("admin_challenge_week", { p_week: week as number, p_state: state, p_limit: limit })) as {
        result?: string;
        mission?: { id: string; week: number; title: string; proof: string | null; points: number; unlocks_on: string };
        counts?: { joined: number; done: number; waiting: number };
        rows?: { member_number: string; done: boolean; completed_on: string | null; goals_set: boolean | null }[];
      } | null;
      if (!data || data.result !== "ok" || !data.mission || !data.counts) return data?.result === "invalid" ? "invalid" as const : null;
      return {
        mission: { id: data.mission.id, week: data.mission.week, title: data.mission.title, proof: data.mission.proof, points: data.mission.points, unlocksOn: data.mission.unlocks_on },
        counts: data.counts,
        rows: (data.rows ?? []).map((row) => ({ memberNumber: row.member_number, done: row.done, completedOn: row.completed_on, goalsSet: row.goals_set })),
      };
    },
    // A member's three goals, for coaches: ok | none | not_found.
    async gamePlan(memberNumber: string) {
      const data = check(await admin.rpc("admin_game_plan", { p_member_number: memberNumber })) as { result?: string; goals?: string[]; updated_at?: string } | null;
      if (data?.result === "ok" && Array.isArray(data.goals) && typeof data.updated_at === "string") {
        return { result: "ok" as const, goals: data.goals, updatedAt: new Date(data.updated_at).toISOString() };
      }
      return { result: data?.result === "none" ? "none" as const : "not_found" as const };
    },
    // The latest season that has opened (so staff still see it after it ends),
    // or the next one before any has opened.
    async leaderboardSeason(today: string): Promise<LeaderboardSeason | null> {
      const rows = check(await admin.from("seasons").select("id, name, opens_on, starts_on, ends_on, target_sessions, target_points, bonus_points")
        .order("starts_on", { ascending: false }).limit(20)) ?? [];
      const opened = rows.find((row) => (row.opens_on ?? row.starts_on) <= today);
      return opened ?? rows.at(-1) ?? null;
    },
    async weekStandings(weekStart: string) {
      return standingRows(check(await admin.rpc("admin_week_standings", { p_week_start: weekStart })) ?? []);
    },
    async seasonStandings() {
      return standingRows(check(await admin.rpc("admin_season_standings")) ?? []);
    },
    async weekWinners(seasonId: string, weekStart: string) {
      const rows = check(await admin.from("week_winners").select("rank, points, awarded_at, members!inner(clubfit_member_id)")
        .eq("season_id", seasonId).eq("week_start", weekStart).order("rank")) ?? [];
      return rows.map((row) => ({ rank: row.rank, memberNumber: (row.members as { clubfit_member_id: string | null }).clubfit_member_id,
        points: row.points, awardedAt: new Date(row.awarded_at).toISOString() }));
    },
    async seasonWinners(seasonId: string) {
      const rows = check(await admin.from("season_winners").select("rank, sessions, points, awarded_at, members!inner(clubfit_member_id)")
        .eq("season_id", seasonId).order("rank")) ?? [];
      return rows.map((row) => ({ rank: row.rank, memberNumber: (row.members as { clubfit_member_id: string | null }).clubfit_member_id,
        // publicSessions, the name the dashboard's contract uses (Jimmy, 4 Dec).
        publicSessions: row.sessions, publicPoints: row.points ?? 0, awardedAt: new Date(row.awarded_at).toISOString() }));
    },
    async setBonusPoints(points: number[]): Promise<{ result: string; points?: number[] }> {
      const data = check(await admin.rpc("admin_set_bonus_points", { p_points: points })) as { result?: string; points?: number[] } | null;
      return { result: data?.result ?? "unavailable", ...(data?.points ? { points: data.points } : {}) };
    },
    // The daily run (server only): the top-3 bonus for a finished week, and the season's top 5 once it has ended.
    async awardWeek(weekStart: string): Promise<{ result: string; winners?: number }> {
      const data = check(await admin.rpc("award_week_bonus", { p_week_start: weekStart })) as { result?: string; winners?: number } | null;
      return { result: data?.result ?? "unavailable", ...(typeof data?.winners === "number" ? { winners: data.winners } : {}) };
    },
    async awardSeason(): Promise<{ result: string; winners?: number }> {
      const data = check(await admin.rpc("award_season_prizes")) as { result?: string; winners?: number } | null;
      return { result: data?.result ?? "unavailable", ...(typeof data?.winners === "number" ? { winners: data.winners } : {}) };
    },
    // Streak rewards and the monthly gym goal (migration 20261206010000; not in
    // the generated types until it is applied, hence the plain calls).
    // Everything the streak needs for every active member: their attended days
    // from the last year (paged: the API returns at most 1,000 rows a time),
    // their holiday weeks, the weekly target and the first milestone.
    async streakInputs(since: string): Promise<StreakInput & { target: number; firstMilestone: number | null }> {
      const from = admin.from.bind(admin) as unknown as (table: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
      const settings = check(await admin.from("settings").select("core_checkins_per_week").single());
      const milestones = (check(await from("streak_milestones").select("weeks").order("weeks").limit(1)) ?? []) as { weeks: number }[];
      const members = ((check(await admin.from("members").select("id").eq("status", "active").limit(20000)) ?? []) as { id: string }[]).map((row) => row.id);
      const days: StreakInput["days"] = [];
      for (let page = 0; page < 200; page += 1) {
        const rows = check(await admin.from("attendance_days").select("member_id, local_date, kinds").gte("local_date", since)
          .order("member_id").order("local_date").range(page * 1000, page * 1000 + 999)) ?? [];
        days.push(...rows);
        if (rows.length < 1000) break;
      }
      const holidayWeeks = check(await admin.from("holiday_weeks").select("member_id, week_start").limit(50000)) ?? [];
      return { members, days, holidayWeeks, target: settings?.core_checkins_per_week ?? 3, firstMilestone: milestones[0]?.weeks ?? null };
    },
    async recordStreaks(rows: { member: string; streak: number }[]): Promise<{ result: string; added?: number }> {
      const rpc = admin.rpc.bind(admin) as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
      const data = check(await rpc("record_streak_rewards", { p_rows: rows })) as { result?: string; added?: number } | null;
      return { result: data?.result ?? "unavailable", ...(typeof data?.added === "number" ? { added: data.added } : {}) };
    },
    // Badges (migration 20261208060000): the streak badges from the streak worked out as Home does, then every
    // badge the database can tell by itself (first post, contributor, core mission, early bird, Summer Survivor,
    // the monthly challenge). Earned once and kept; no points.
    async recordStreakBadges(rows: { member: string; streak: number }[]): Promise<{ result: string; added?: number }> {
      const rpc = admin.rpc.bind(admin) as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
      const data = check(await rpc("record_streak_badges", { p_rows: rows })) as { result?: string; added?: number } | null;
      return { result: data?.result ?? "unavailable", ...(typeof data?.added === "number" ? { added: data.added } : {}) };
    },
    async awardBadges(): Promise<{ result: string; members?: number; added?: number }> {
      const rpc = admin.rpc.bind(admin) as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
      const data = check(await rpc("award_badges_daily")) as { result?: string; members?: number; added?: number } | null;
      return { result: data?.result ?? "unavailable",
        ...(typeof data?.members === "number" ? { members: data.members } : {}), ...(typeof data?.added === "number" ? { added: data.added } : {}) };
    },
    async awardGoal(): Promise<{ result: string; months?: number; winners?: number }> {
      const rpc = admin.rpc.bind(admin) as unknown as (fn: string, args?: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>;
      const data = check(await rpc("award_community_goal")) as { result?: string; months?: number; winners?: number } | null;
      return { result: data?.result ?? "unavailable",
        ...(typeof data?.months === "number" ? { months: data.months } : {}), ...(typeof data?.winners === "number" ? { winners: data.winners } : {}) };
    },
    async gymTimeZone(): Promise<string> {
      const settings = check(await admin.from("settings").select("timezone").single());
      return settings?.timezone ?? "Australia/Melbourne";
    },
    // Claims a request id. Returns the stored answer when it was already used,
    // "conflict" when the id was used for a different request, "pending" while
    // another attempt is running, or null when this caller should do the work.
    // Retrying after an outage, or after an attempt that died (over 2 minutes
    // with no answer), is a single conditional update, so only one caller wins.
    async claimRequest(requestId: string, action: string, memberId: string | null, bodyHash: string): Promise<{ response: Json } | "pending" | "conflict" | null> {
      const inserted = await admin.from("admin_requests").insert({ request_id: requestId, action, member_id: memberId, body_hash: bodyHash });
      if (!inserted.error) return null;
      if ((inserted.error as { code?: string }).code !== "23505") throw inserted.error;
      const existing = check(await admin.from("admin_requests").select("action, member_id, body_hash, response, created_at").eq("request_id", requestId).single());
      if (!existing) return "pending";
      if (existing.action !== action || existing.member_id !== memberId || existing.body_hash !== bodyHash) return "conflict";
      const response = existing.response as { retry?: boolean } | null;
      if (response && !response.retry) return { response: existing.response as Json };
      const now = new Date();
      const reclaim = admin.from("admin_requests").update({ response: null, created_at: now.toISOString() }).eq("request_id", requestId);
      const won = response?.retry
        ? await reclaim.filter("response->>retry", "eq", "true").select("request_id")
        : await reclaim.is("response", null).lt("created_at", new Date(now.getTime() - 120_000).toISOString()).select("request_id");
      if (won.error) throw won.error;
      return (won.data ?? []).length > 0 ? null : "pending";
    },
    async finishRequest(requestId: string, response: Json) {
      check(await admin.from("admin_requests").update({ response }).eq("request_id", requestId));
    },
    async audit(actor: Actor, action: string, memberId: string | null, details: Record<string, unknown>) {
      check(await admin.from("admin_audit").insert({
        staff_name: actor.name, action, target_type: memberId ? "member" : null, target_id: memberId,
        details: { staffId: actor.staffId, ...details } as NonNullable<Json>,
      }));
    },
  };
}
export type AdminStore = ReturnType<typeof adminStore>;
