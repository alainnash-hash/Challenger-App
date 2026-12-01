# Session 1 — Foundation (base only, no feature screens)

You are building the base of the AHP Rewards app. Read AGENTS.md first, especially "No guessing".
This session is deliberately narrow. Do ONLY the steps below, in order. After each step: run what it says,
commit, and move on. There are 3 STOP points where you must wait for Nash.

## Facts you can rely on (don't look for others)
- Repo: empty GitHub repo (maybe a README), cloned to this folder. AGENTS.md and design/ are in the root.
- Hosting: Vercel project already linked to this repo with the Next.js preset. Pushing to `main` deploys;
  pushing a branch makes a preview deployment.
- Database: Supabase project already created in the Sydney region. Nash will give you the project ref and keys.
- Gym timezone: Australia/Sydney. Package manager: npm. Node 20+.
- Email (Resend) is NOT ready yet. Do not set up auth email or any login in this session.
- design/Main.dc.html shows the app shell (dark theme, bottom nav). design/assets/ahp-logo.png is the logo
  (white text and a green swoosh on a transparent background, 480x380).

## Ground rules for this session
- Work on a branch `session-1-foundation`. Small commits, one per step, message like `step 3: supabase clients`.
- Never put a real key, URL or project ref in any committed file. Real values only go in `.env.local` (gitignored).
- If a command fails, show the error and fix the cause. Don't skip the step or fake its result.
- If anything here conflicts with the installed version of a library, follow the installed version's docs
  and tell me what you changed and why.

---

## Step 0 — Check the environment, then STOP (stop point 1)
Run and report: `node -v`, `npm -v`, `git status`, `git remote -v`, `ls -la`.
If Node is below 20, stop and tell me. If the repo has files other than README.md, AGENTS.md, design/, prompts/
and .git, list them and stop. Otherwise say "Step 0 OK" with the versions and wait for me to say "go".

## Step 1 — Scaffold Next.js
1. create-next-app refuses a non-empty folder. Temporarily move README.md, AGENTS.md, design/ and prompts/ to `../_hold/`.
2. Run: `npx create-next-app@latest . --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm`
   Accept defaults for any other prompt (Turbopack yes). Don't pick a different router or folder layout.
3. Move README.md, AGENTS.md, design/ and prompts/ back. Keep our README (we'll rewrite it in Step 12).
4. In tsconfig.json make sure `"strict": true` and add `"noUncheckedIndexedAccess": true`.
5. Write down the installed versions of next, react, tailwindcss and typescript. You'll need them for later steps.
6. `npm run build` must pass. Commit.

## Step 2 — Install exactly these packages
- `npm i @supabase/supabase-js @supabase/ssr zod server-only lucide-react`
- `npm i -D supabase vitest @vitejs/plugin-react vite-tsconfig-paths jsdom @testing-library/react @testing-library/jest-dom @playwright/test sharp`
- `npx playwright install chromium`
- shadcn/ui: `npx shadcn@latest init` (style default, base colour neutral, CSS variables yes). Then:
  `npx shadcn@latest add button card input label switch tabs badge progress separator`
Nothing else. Commit.

## Step 3 — Scripts and folder structure
package.json scripts (keep dev/build/start/lint from the scaffold):
```json
"typecheck": "tsc --noEmit",
"test": "vitest run",
"test:watch": "vitest",
"e2e": "playwright test",
"db:types": "supabase gen types typescript --linked --schema public > src/lib/database.types.ts",
"icons": "node scripts/make-icons.mjs"
```
Create this structure (empty files get a one-line comment saying what will go there and in which session):
```
src/
  app/
    (app)/layout.tsx          app shell with bottom nav
    (app)/page.tsx            Home placeholder
    (app)/missions/page.tsx   placeholder
    (app)/rewards/page.tsx    placeholder
    (app)/community/page.tsx  placeholder
    join/page.tsx             placeholder (Session 2)
    offline/page.tsx          offline fallback
    api/health/route.ts
    manifest.ts
    layout.tsx                root layout: fonts, metadata, viewport
    globals.css
  components/
    bottom-nav.tsx
    sw-register.tsx
    ui/                       (shadcn)
  lib/
    supabase/client.ts        browser client
    supabase/server.ts        server client (cookies)
    supabase/admin.ts         service client, server-only
    domain/time.ts            pure date helpers + tests
    env.ts                    validated env with zod
    database.types.ts         generated
supabase/                     created by supabase init
scripts/make-icons.mjs
public/sw.js
public/icons/
tests/e2e/smoke.spec.ts
vitest.config.ts
playwright.config.ts
.env.example
.github/workflows/ci.yml
```
Commit.

## Step 4 — Environment variables
`.env.example` (names only, with a comment on each):
```
# Supabase (Project Settings > API). The dashboard may call these "anon"/"service_role" (legacy)
# or "publishable"/"secret" (new). Either works; use what Nash gives you.
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=
# Later sessions (leave empty now)
AHP_SYNC_BASE_URL=
AHP_SYNC_API_KEY=
AHP_SYNC_WEBHOOK_SECRET=
REWARDS_ADMIN_KEY=
CRON_SECRET=
```
`src/lib/env.ts`: zod schemas. A public one (URL + publishable key) safe to import anywhere, and a server one
(adds SUPABASE_SECRET_KEY) that starts with `import "server-only"`. Throw a clear error naming the missing variable.
Later-session variables are optional for now. Make sure `.env.local` is in .gitignore. Commit.

## Step 5 — Supabase clients
Follow the official @supabase/ssr guide for Next.js App Router for the INSTALLED versions
(cookies() is async in recent Next.js; check yours).
- client.ts: `createBrowserClient<Database>(url, publishableKey)`
- server.ts: `createServerClient<Database>` with Next's cookies, for Server Components, Server Actions and routes
- admin.ts: `import "server-only"` first line, `createClient<Database>(url, secretKey, { auth: { persistSession: false } })`
- Session refresh middleware: NOT in this session (no login yet). Leave a comment in server.ts saying Session 2 adds it.
Grep the client bundle after `npm run build` for the secret key's env var name and confirm it's absent. Commit.

## Step 6 — Link Supabase, then STOP (stop point 2)
1. `npx supabase init` (say no to any VS Code / Deno prompts).
2. Ask me to run `npx supabase login` in the terminal myself and to give you the project ref.
   Wait. Then run `npx supabase link --project-ref <ref I give you>` (it may ask me for the DB password; let me type it).
3. Ask me to put the URL and keys in `.env.local`. Don't print them back.

## Step 7 — First migration (copy this SQL exactly)
Create the file with `npx supabase migration new init` (it gets a timestamp name; that's correct).
Paste exactly this, then run `npx supabase db push`. If push fails, show the error; don't rewrite the schema.
```sql
-- Enums
create type public.member_status as enum ('pending_link', 'active', 'inactive');
create type public.checkin_zone as enum ('front_door', 'recovery_room', 'class', 'other');

-- updated_at helper
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

-- Settings: exactly one row
create table public.settings (
  id boolean primary key default true check (id),
  gym_name text not null default 'AHP',
  timezone text not null default 'Australia/Sydney',
  core_checkins_per_week int not null default 3 check (core_checkins_per_week between 1 and 7),
  points_checkin int not null default 10 check (points_checkin >= 0),
  points_recovery int not null default 15 check (points_recovery >= 0),
  points_core_mission int not null default 50 check (points_core_mission >= 0),
  points_all_missions_bonus int not null default 200 check (points_all_missions_bonus >= 0),
  holiday_max_days int not null default 28 check (holiday_max_days between 0 and 365),
  updated_at timestamptz not null default now()
);
insert into public.settings default values on conflict do nothing;

-- Members (linked to ClubFit through ahp-sync in Session 2)
create table public.members (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  clubfit_member_id text unique,
  first_name text,
  email text not null,
  nickname text check (nickname is null or char_length(nickname) between 2 and 24),
  show_on_leaderboard boolean not null default true,
  photo_consent boolean not null default false,
  status public.member_status not null default 'pending_link',
  membership_type text,
  entitlements jsonb not null default '{}'::jsonb,
  entitlements_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index members_email_lower_idx on public.members (lower(email));

-- Check-ins (arrive from ahp-sync in Session 3)
create table public.checkins (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  event_id text not null unique,
  occurred_at timestamptz not null,
  local_date date not null,
  zone public.checkin_zone not null,
  created_at timestamptz not null default now()
);
create index checkins_member_date_idx on public.checkins (member_id, local_date);

-- Points: append-only ledger. Balance = sum(amount). Never update rows.
create table public.points_ledger (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  amount int not null check (amount <> 0),
  reason text not null,
  source_type text not null,
  source_id text not null,
  created_at timestamptz not null default now(),
  unique (source_type, source_id)
);
create index points_ledger_member_idx on public.points_ledger (member_id);

-- Weekly streak record (week_start is always a Monday in gym time)
create table public.weekly_streaks (
  member_id uuid not null references public.members(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  core_met boolean not null default false,
  holiday_protected boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (member_id, week_start)
);

-- What each membership type sees (rows created from ahp-sync data in Session 2)
create table public.membership_rules (
  membership_type text primary key,
  show_recovery_missions boolean not null default true,
  coaching_offer text not null default 'hide' check (coaching_offer in ('hide', 'try_paid')),
  physio_offer text not null default 'hide' check (physio_offer in ('hide', 'try_paid')),
  notes text,
  updated_at timestamptz not null default now()
);

-- Staff actions log (written by admin endpoints from Session 2 on)
create table public.admin_audit (
  id uuid primary key default gen_random_uuid(),
  staff_name text not null,
  action text not null,
  target_type text,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- updated_at triggers
create trigger settings_updated_at before update on public.settings for each row execute function public.set_updated_at();
create trigger members_updated_at before update on public.members for each row execute function public.set_updated_at();
create trigger weekly_streaks_updated_at before update on public.weekly_streaks for each row execute function public.set_updated_at();
create trigger membership_rules_updated_at before update on public.membership_rules for each row execute function public.set_updated_at();

-- The signed-in member's id (active members only)
create or replace function public.current_member_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.members where auth_user_id = auth.uid() and status = 'active'
$$;
revoke all on function public.current_member_id() from public, anon;
grant execute on function public.current_member_id() to authenticated;

-- Row level security: on for every table. No policy = no access from the app.
alter table public.settings enable row level security;
alter table public.members enable row level security;
alter table public.checkins enable row level security;
alter table public.points_ledger enable row level security;
alter table public.weekly_streaks enable row level security;
alter table public.membership_rules enable row level security;
alter table public.admin_audit enable row level security;

-- Nothing for anonymous visitors
revoke all on all tables in schema public from anon;

create policy "members read settings" on public.settings
  for select to authenticated using (true);

create policy "member reads own row" on public.members
  for select to authenticated using (auth_user_id = (select auth.uid()));
create policy "member updates own row" on public.members
  for update to authenticated using (auth_user_id = (select auth.uid())) with check (auth_user_id = (select auth.uid()));
-- Members may only change these three columns themselves
revoke update on public.members from authenticated;
grant update (nickname, show_on_leaderboard, photo_consent) on public.members to authenticated;

create policy "member reads own checkins" on public.checkins
  for select to authenticated using (member_id = (select public.current_member_id()));
create policy "member reads own points" on public.points_ledger
  for select to authenticated using (member_id = (select public.current_member_id()));
create policy "member reads own streaks" on public.weekly_streaks
  for select to authenticated using (member_id = (select public.current_member_id()));
-- membership_rules and admin_audit: no policies on purpose (server only)
```
Then `npm run db:types` and commit the migration and generated types.

## Step 8 — RLS check, then STOP (stop point 3)
Write `scripts/check-rls.mjs` that uses ONLY the URL + publishable key (no login) to select from every table and
prints the row count or error for each. Every table must return 0 rows or a permission error. Show me the output
and wait for "go". If any table returns rows, stop and tell me.

## Step 9 — Pure date helpers with tests
`src/lib/domain/time.ts` (no imports from Next or Supabase):
- `toLocalDate(isoInstant: string, timeZone: string): string` → "YYYY-MM-DD" in that zone (use Intl.DateTimeFormat)
- `weekStartFor(localDate: string): string` → the Monday of that week, "YYYY-MM-DD"
Vitest cases (Australia/Sydney): 13:30Z on a Sunday is already Monday in Sydney; a check-in at 23:59 Sydney
Sunday stays in that week; the DST start weekend (first Sunday of October) and DST end weekend (first Sunday of
April) both map correctly; a date string that is already Monday returns itself. `npm test` must pass. Commit.

## Step 10 — App shell (match design/Main.dc.html)
- Root layout: Inter and Space Grotesk via next/font/google as CSS variables; `<html lang="en-AU">`.
  `export const viewport` with themeColor #0E0F12 and viewportFit "cover". Metadata: title "AHP Rewards",
  appleWebApp { capable: true, title: "AHP Rewards", statusBarStyle: "black-translucent" }.
- globals.css: the colour tokens from AGENTS.md as CSS variables, wired into Tailwind the way the INSTALLED
  Tailwind version expects (v4 = CSS-first `@theme` in globals.css, no tailwind.config.js). Dark only for now.
  Body background #0E0F12, text #F2F3F5.
- (app)/layout.tsx: content area + `<BottomNav />` fixed at the bottom with safe-area padding
  (`env(safe-area-inset-bottom)`). Content gets bottom padding so nothing hides behind the nav.
- bottom-nav.tsx: client component, 4 links (Home /, Missions /missions, Rewards /rewards, Community /community),
  lucide icons (House, Target, Gift, Users), active item lime #C8F04B via usePathname, 44px+ tap targets,
  `aria-current="page"` on the active link.
- Each placeholder page: the page title in Space Grotesk and one muted line: "Coming in Session N"
  (Home: 3, Missions: 4, Rewards: 5, Community: 6). Join page: AHP logo + "Sign in coming in Session 2".
- No login, no data fetching, no fake data on these pages.
Check at 375px wide in the browser. Commit.

## Step 11 — PWA (no plugins)
- Do NOT use next-pwa or any PWA library.
- `scripts/make-icons.mjs` (sharp): centre design/assets/ahp-logo.png on a #0E0F12 square and write
  public/icons/icon-192.png, icon-512.png (logo at about 70% width), maskable-512.png (logo at about 55% width,
  so it survives circle masks) and apple-touch-icon.png (180x180). Run `npm run icons` and commit the PNGs.
- `src/app/manifest.ts` (Next metadata route): name "AHP Rewards", short_name "AHP", start_url "/",
  display "standalone", background_color and theme_color #0E0F12, the icons above (maskable one with purpose "maskable").
  Add the apple touch icon through metadata icons.
- `public/sw.js`, hand-written and small: on install, cache "/", "/offline" and the icons; on fetch, network-first
  for page navigations with the /offline page as fallback. Never cache /api/* or any Supabase request.
  Version the cache name and delete old caches on activate.
- `components/sw-register.tsx`: registers /sw.js only when `process.env.NODE_ENV === "production"`.
Commit.

## Step 12 — Health route, tests, CI, docs
- `api/health/route.ts`: `export const dynamic = "force-dynamic"`, Node runtime. Uses the admin client to read
  `settings` and returns `{ ok: true, db: true, timezone }`; on error `{ ok: false, db: false }` with status 503.
  Never return keys or error details.
- vitest.config.ts (jsdom, tsconfig paths). playwright.config.ts (webServer runs `npm run build && npm run start`,
  one project: Chromium at 375x812). `tests/e2e/smoke.spec.ts`: Home loads, tapping each nav item changes the
  page title, the active item has aria-current.
- `.github/workflows/ci.yml`: on push and pull_request, Node 20, `npm ci`, lint, typecheck, test, build
  (build uses placeholder env values; no real secrets in CI).
- README.md: what the app is, prerequisites, setup steps, env vars, scripts, how to run migrations and regenerate
  types, and where the session prompts are (prompts/). Keep AGENTS.md as the rules file.
- `CLAUDE.md` (for Claude Code, who takes over later) containing only:
  "Read AGENTS.md first and follow it. It is the source of truth for this repo. Session history is in docs/sessions.md."
- `docs/sessions.md`: a short log entry for Session 1 (what was built, decisions, anything left open).
Commit.

## Step 13 — Ship
1. Run, in order, and paste a one-line result for each: `npm run lint`, `npm run typecheck`, `npm test`,
   `npm run build`, `npm run e2e`.
2. Push the branch and open a pull request into main titled "Session 1: foundation".
3. Tell me which env vars to add in Vercel (Production and Preview): the three Supabase ones only.
   Remind me to set Settings > Functions > Region to Sydney (syd1).
4. Don't merge. I'll check the preview and merge.

## Done when (all must be true, with evidence)
- Every command in Step 13.1 passes
- The Vercel preview loads at 375px wide with the dark shell and working bottom nav
- /api/health on the preview returns ok: true, db: true, timezone "Australia/Sydney"
- check-rls output shows no rows readable without login
- On an iPhone: Share > Add to Home Screen shows the AHP icon and opens full screen without the browser bar
- The secret key's name doesn't appear anywhere in the built client JS

## Not in this session (don't start these)
Login, middleware, ahp-sync calls, webhooks, points logic beyond the date helpers, missions, rewards, community,
seasons, push notifications, analytics, any extra package or page.

## Final summary (required format)
1. What was built (by step)  2. Exact versions installed  3. Migration file name  4. Env vars needed
5. What Nash should test on his phone  6. Anything that deviated from this prompt and why  7. Suggestions (not built)
