# Summer Survivor Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Members join Summer Survivor, see x/12, do the weekly mission (app missions by posting in Community, gym missions by Mark as done), share to their story, use holiday mode with away workouts, and post and high-five in a real Community feed.

**Architecture:** Each member action is one `security definer` SQL function callable by `authenticated`. It resolves the member with `current_member_id()`, checks the season, dates and caps, and writes the row and its ledger award in one transaction. Route handlers under `/api/survivor/*` and `/api/community/*` take a plain form POST: same-origin check, Zod on inputs, `client.rpc` with the member's own session, then a 303 back to the page with `?survivor=<outcome>`. Pages read the member's own rows under RLS and turn them into display data with pure functions.

**Tech Stack:** Next.js 16 App Router route handlers, Supabase Postgres (RLS, plpgsql), Zod 4, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-04-summer-survivor-design.md`; rules: `D:/Project Folder/ahp-sync/outputs/rewards-connect/SUMMER-SURVIVOR-RULES-2026-12-04.md`.

## Global Constraints
- **Season:** 2026-12-07 to 2027-01-25 inclusive, in `settings.timezone` days; weeks run Mon–Sun; target 12.
- **Numbers live in the database** (`seasons` columns), never in code: target 12, away per week 3, holiday weeks 2, mission points 40, share points 10.
- **Session counting:** at most one session per local day, from attended days (kinds non-empty), away workouts and gym-mission completion days.
- **Privacy:** anything other members see uses `countsPublicly` (days of only physio/coaching excluded) and the public name (nickname, else first name), never kinds or emails.
- **Reward copy:** "Survivor reward: coming soon" while `seasons.reward_text` is null.
- **Points:** ledger rows only, with unique `(source_type, source_id)`: `season_mission` / `<member>:<mission>`, `story_share` / `<member>:<week_start>`.
- **Post text:** 1–500 characters, trimmed.
- **Writes:** no member write grants on the new tables; writes only through the functions. Every function is revoked from `public` and `anon`, granted to `authenticated`, with `search_path ''`.
- **Process:** no new packages. UI previews go to Nash before merge. The migration goes to Jimmy for review, then Nash approves applying it directly.

## Review Focus
- **A post or mission on the last evening of a week**, local vs UTC: everything is dated with `(now() at time zone settings.timezone)::date`. Test a completion at 23:30 Sunday local, which lands in that week.
- **Acting before joining or outside the season**: missions, share, holiday mode and away workouts all return `not_joined` or `not_running`. Posting in Community still works.
- **Double tap or a resubmitted form**: the second call returns `already` and awards nothing. Test calling each function twice.
- **A mission and a visit on the same day**: one session, not two. Covered in the `survivorProgress` tests.
- **Week 4 for a member without recovery**: shows the mobility alternative text. Covered in the `survivorProgress` tests.

---

### Task 1: Migration, types, RLS list

**Files:**
- Create: `supabase/migrations/20261204150000_summer_survivor.sql`
- Modify: `src/lib/database.types.ts` (regenerate after apply; hand-add before)
- Modify: `scripts/check-rls.mjs` (`tables` list gains the 9 new tables)
- Modify: the existing migration static test if it lists tables or functions (search `dropped`/`live` in `src/**/migrations*.test.ts`)

**Interfaces (produces):**
- **Tables** (RLS on; `select` to `authenticated` through own-row policies, except where noted):
  - `seasons(id uuid pk, slug text unique, name, label, starts_on date, ends_on date, target_sessions int, reward_text text null, away_per_week int, holiday_weeks_max int, mission_points int, share_points int)`: every authenticated member can read every row.
  - `season_missions(id uuid pk, season_id, week int, title, body, place text check in ('app','gym'), alt_title text null, alt_body text null, unlocks_on date)`: every authenticated member can read every row.
  - `season_members(season_id, member_id, joined_at, pk(season_id, member_id))`
  - `holiday_weeks(season_id, member_id, week_start date, pk(season_id, member_id, week_start))`
  - `away_workouts(member_id, local_date date, workout text check in ('run','walk','swim','ride','home','other'), created_at, pk(member_id, local_date))`
  - `mission_completions(member_id, mission_id, completed_on date, post_id uuid null references community_posts on delete set null, pk(member_id, mission_id))`
  - `share_claims(member_id, week_start date, pk(member_id, week_start))`
  - `community_posts(id uuid pk, member_id, mission_id uuid null, body text check (char_length(btrim(body)) between 1 and 500), created_at)`: no select policy; read only through `community_feed`.
  - `high_fives(post_id, member_id, pk(post_id, member_id))`: no select policy.
- **Functions** (`authenticated`, return `jsonb {result: text, ...}`):
  - `survivor_join()`: `joined` | `already` | `not_running` | `not_linked`. Allowed from today through `ends_on`; joining before 7 Dec is allowed.
  - `survivor_mark_gym_mission(p_mission uuid)`: `done` | `already` | `not_joined` | `not_this_week` | `not_gym`. Completed on today; awards `mission_points`.
  - `community_post(p_body text, p_mission uuid default null)`: `{result:'posted', id}`, plus `mission:'done'|'already'|'not_this_week'|'not_joined'` when `p_mission` is given. The post is written even if the mission part fails.
  - `community_high_five(p_post uuid)`: toggles; `{result:'on'|'off'}`.
  - `community_delete_post(p_post uuid)`: own posts only; `deleted` | `not_found`. Mission points stay.
  - `survivor_set_holiday(p_on boolean)`: for this week; `on` | `off` | `limit` | `not_joined`. Turning off is only allowed while no away workout is logged that week (otherwise `in_use`).
  - `survivor_log_away(p_workout text)`: today; `logged` | `already` | `limit` | `holiday_off` | `not_joined`.
  - `survivor_claim_share()`: this week; `claimed` | `already` | `not_joined`; awards `share_points`.
  - `community_feed(p_limit int default 50)`: rows of `(id, name, initial, posted_at, body, mission_title, high_fives int, mine bool, high_fived bool)`, newest first. Only for active members; the name is the nickname, else the first name, never anything else.
- **Seed:** one season (slug `summer-survivor-2026`, name "Summer Survivor", label "Summer season", 2026-12-07 to 2027-01-25, 12, null, 3, 2, 40, 10). Seven missions copied from the rules table (week, title, place, `unlocks_on` = each Monday), plus week 4's alternative text: "Do a 10-minute mobility routine".

- [ ] **Step 1:** Write the migration per the Interfaces, following the `apply_attendance_days` style: `security definer`, `search_path ''`, explicit revoke and grant, every table RLS on, `revoke all … from anon, authenticated`, then grant `select` only where a policy exists.
- [ ] **Step 2:** Add the tables and functions to `database.types.ts` by hand, and add the 9 tables to `check-rls.mjs`.
- [ ] **Step 3:** `npx tsc --noEmit` and `npx vitest run` pass.
- [ ] **Step 4:** Dry run: `npx supabase db push --dry-run --remote` lists only this file.
- [ ] **Step 5:** Commit. Send the SQL to Jimmy for review, then get Nash's direct OK, then apply. Live checks:
  - `check:rls` passes on 19 tables;
  - a read-only privilege query shows `anon` without execute on every new function and without select on every new table, and `authenticated` without insert/update/delete on every new table;
  - regenerate the types and diff them.

### Task 2: Season progress (pure)

**Files:**
- Create: `src/lib/domain/survivor.ts`, `src/lib/domain/survivor.test.ts`
- Modify: `src/lib/domain/home.ts`: `season` gains `joined: boolean`, `reward: string | null`, `mission`, `share`, `holiday`; the season card treats `reward` null as coming soon.

**Interfaces (produces):**
```ts
export type SurvivorRows = {
  season: { id: string; name: string; label: string; starts_on: string; ends_on: string; target_sessions: number; reward_text: string | null; away_per_week: number; holiday_weeks_max: number; mission_points: number; share_points: number };
  missions: { id: string; week: number; title: string; body: string; place: "app" | "gym"; alt_title: string | null; alt_body: string | null; unlocks_on: string }[];
  joined: boolean;
  days: { local_date: string; kinds: string[] }[];   // own attendance_days
  away: { local_date: string }[];
  completions: { mission_id: string; completed_on: string }[];
  holidayWeeks: string[];                              // week_start dates
  shareWeeks: string[];
  recoveryAccess: boolean;
};
export type Survivor = {
  name: string; label: string; week: number; weeks: number; sessions: number; target: number; reward: string | null; joined: boolean; running: boolean; startsOn: string;
  mission: { id: string; title: string; body: string; place: "app" | "gym"; points: number; done: boolean } | null;
  share: { points: number; claimed: boolean };
  holiday: { on: boolean; weeksUsed: number; weeksMax: number; awayThisWeek: number; awayMax: number; loggedToday: boolean };
};
export function survivorProgress(rows: SurvivorRows, today: string): Survivor;
```

- [ ] **Step 1: Failing tests in `survivor.test.ts`:**
  - "counts one session a day across visits, away workouts and gym missions": a visit and a gym completion on 2026-12-08 plus an away workout on 2026-12-09 → `sessions` 2.
  - "ignores days outside the season and revoked days": 2026-12-06 and a `kinds: []` day → not counted.
  - "week number and this week's mission": today 2026-12-15 → `week` 2, mission week 2; today 2026-12-05 → `week` 1, `running` false, mission week 1 (shown as coming up).
  - "week 4 shows the mobility alternative without recovery": today 2026-12-28, `recoveryAccess` false → the title is "Do a 10-minute mobility routine".
  - "app missions count no session": an app completion on 2026-12-10 with no visit → `sessions` 0, `mission.done` true.
  - "holiday and share state for this week": `holidayWeeks` includes 2026-12-14 and two away workouts that week → `on` true, `awayThisWeek` 2, `weeksUsed` 1; `shareWeeks` includes 2026-12-14 → `share.claimed` true.
  - "after the end: week clamps to 7, running false".
- [ ] **Step 2:** `npx vitest run src/lib/domain/survivor.test.ts` fails (module missing).
- [ ] **Step 3:** Implement `survivorProgress` with `weekStart` and `addDays` from `./attendance`.
  - `weeks = floor((ends_on - starts_on) / 7)`, which is 7 for these dates.
  - `week = clamp(floor((today - starts_on) / 7) + 1, 1, weeks)`. The final day, Mon 25 Jan, still counts as week 7 (rules: "25 Jan is the final day").
  - Sessions count every day from `starts_on` through `ends_on`.
- [ ] **Step 4:** Tests pass. Update the home schema and the season card (reward null → "Survivor reward: coming soon"; not joined → a Join form posting to `/api/survivor/join`), and update the existing home and season tests.
- [ ] **Step 5:** Commit.

### Task 3: Loading the season for Home and Missions

**Files:**
- Modify: `src/lib/member/progress.server.ts` (add the season reads to the existing `Promise.all`), `src/lib/member/progress.ts` (`homeFromRows` takes the optional `survivor` rows and sets `season`)
- Test: `src/lib/member/progress.test.ts`

**Interfaces:** consumes `survivorProgress`. `homeFromRows({..., survivor?: SurvivorRows})` puts `season` on `HomeDashboardData` when a season row exists.

- [ ] **Step 1:** Failing test: "puts Summer Survivor on Home when a season exists", with rows → `home.season.target` 12 and `joined` false.
- [ ] **Step 2:** Implement the reads, all with the member's session: `seasons` (latest by `starts_on` whose `ends_on` is today or later), `season_missions`, own `season_members`, `away_workouts`, `mission_completions`, `holiday_weeks`, `share_claims`. `recoveryAccess` comes from the entitlements snapshot.
- [ ] **Step 3:** Missions page passes `season` too (`src/app/(app)/missions/page.tsx`).
- [ ] **Step 4:** Tests pass; commit.

### Task 4: Action routes

**Files:**
- Create: `src/lib/survivor/actions.ts`, `src/lib/survivor/actions.test.ts`
- Create: `src/app/api/survivor/[action]/route.ts`, `src/app/api/community/[action]/route.ts`

**Interfaces:**
- `runMemberAction(request: Request, action: string): Promise<Response>`
- **Survivor actions** (`/api/survivor/*`): `join`, `gym-mission` (form field `mission` uuid), `holiday` (`on`: `"1"`/`"0"`), `away` (`workout` in the enum), `share`.
- **Community actions** (`/api/community/*`): `post` (`body`, optional `mission`), `high-five` (`post`), `delete` (`post`).
- **Order of checks:**
  1. same-origin via `isSameOriginPost`, else 403;
  2. signed in, else 303 to `/join`;
  3. Zod on form fields, else 303 back with `invalid`;
  4. rate limit `takeRateLimit("member-action", userId, 30, 60)`;
  5. `client.rpc(fn, args)`;
  6. 303 to the `back` page (`/`, `/missions` or `/community`, from a fixed map, never from the request) with `?survivor=<result>`.

  Errors → `unavailable`.

- [ ] **Step 1:** Failing tests, with Supabase and the rate limit mocked:
  - cross-origin → 403;
  - signed out → `/join`;
  - post body of 501 characters → `invalid` and no rpc;
  - `gym-mission` → rpc `survivor_mark_gym_mission` with `{ p_mission }`;
  - a post with a mission → `community_post` with `{ p_body, p_mission }`;
  - the redirect goes to `/missions?survivor=done`;
  - an unknown action → 404;
  - rpc error → `unavailable`.
- [ ] **Step 2:** Implement; the tests pass. Commit.

### Task 5: Screens (preview to Nash)

**Files:**
- Modify: `src/components/season-card.tsx` (Join; reward coming soon)
- Modify: `src/components/missions-dashboard.tsx` (a Survivor section replacing the season strip: this week's mission card, Share card, Holiday card)
- Create: `src/components/survivor-share.tsx` (client: draws the progress card on a canvas sized 1080×1920; `navigator.share({ files })` when `canShare`, else downloads the PNG; then shows a Done form posting to `/api/survivor/share`)
- Modify: `src/components/community-feed.tsx` and `src/app/(app)/community/page.tsx` (real feed from `community_feed`; post box; high-five and delete forms; mission tag; `?mission=<id>` prefills the tag)
- Modify: `src/lib/domain/community.ts` (posts from the feed rows; drop sample-only fields)
- Test: component tests for each new state, and an e2e journey on the fixture server.

**Copy (exact):**
- buttons: "Join Survivor", "Post in Community", "Mark as done", "Share to your story", "Done, I shared it", "Holiday mode", "Log an away workout", "Post";
- reward: "Survivor reward: coming soon";
- outcomes:
  - done → "Mission done: +40 points";
  - already → "Already done this week";
  - limit → "You’ve reached this week’s limit";
  - not_joined → "Join Survivor first".

- [ ] **Step 1:** Component tests for the states: not joined, joined, mission app/gym/done, share claimed, holiday on/off/limit, feed empty/posts/mine.
- [ ] **Step 2:** Implement; tests pass.
- [ ] **Step 3:** Screenshots at 390×844 (a temporary `zz-` spec on the fixture server) → Nash. Merge only after his OK.

### Task 6: Weekly leaderboard (by 14 Dec)

**Files:**
- New migration: `survivor_leaderboard(p_week_start date)`, returning `(name, initial, sessions, mission_points, me bool)` for opted-in members.
  - Sessions are public: days with a public kind, plus away workouts, plus gym-mission days, within that week.
  - Order: sessions desc, mission points desc, name.
- Community tab card: "This week's top Survivors".

- [ ] **Step 1:** A pure TS mirror of the public-session rule, with tests (physio-only day excluded).
- [ ] **Step 2:** The migration follows the same review and approval path as Task 1; then the card; preview to Nash.
