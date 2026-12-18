# AHP Rewards — project rules for Codex

A member rewards and retention app for Asset Health & Performance (AHP), one gym.
Members earn points and streaks from gym check-ins, weekly missions and coach-set workouts,
spend points in a rewards shop, unlock guaranteed streak milestones, join seasonal programs
(e.g. Summer Survivor), use holiday mode when away, and post in a gym community feed.
Owner: Nash. Staff/admin screens live in a different app (ahp-pulse-web); this app only exposes
admin API endpoints for it.

## Stack (do not change without asking)
- Next.js (App Router, TypeScript strict, `src/`), Tailwind CSS, shadcn/ui, Zod
- Installable PWA: web manifest, icons, service worker (offline shell only). Mobile-first; also works on desktop
- Supabase: Postgres, Auth (6-digit email code only), Storage, RLS. Region Sydney (ap-southeast-2)
- Schema changes only through Supabase CLI migrations in `supabase/migrations/`. Never edit the schema in the dashboard
- Hosting: Vercel, functions region `syd1`. Scheduled jobs use Vercel Cron
- Sign-in codes: Supabase Auth email OTP, delivered through GoHighLevel by the Supabase Send Email hook
  (Nash's decision, 2026-12-03; replaces Resend SMTP). Only existing GHL contacts receive a code
- Tests: Vitest for all pure domain logic; Playwright for one happy-path journey per feature

## Data boundaries (critical)
- **ahp-sync is the source of truth** for members, memberships and check-ins. It lives in another repo on Netlify.
- This app stores only: the member's `clubfit_member_id`, first name, email, chosen nickname, and its own data
  (points, streaks, missions, proof, rewards, posts, seasons). Never copy billing, contract, payment or address data.
  Exception (Nash, 17 Dec: "Yes, 60 days max"): a referred friend's last name, email and mobile, kept at most 60 days
  (erased the day after the 60th day, or when they join); their first name stays for the inviting member's list.
- Physio, PT and coaching arrive only as "attended on <date>". Never store or display clinical information.
  Physio activity never appears in the feed, leaderboards or anything other members can see.
- The browser never calls ahp-sync. All calls go server-side with `AHP_SYNC_API_KEY`.
- Incoming check-ins arrive by signed webhook (HMAC-SHA256, `AHP_SYNC_WEBHOOK_SECRET`) and are idempotent by `event_id`.

## Membership entitlements (critical)
- Every member has a membership type from ahp-sync (e.g. Gold). What each type includes comes from the existing
  membership data in ahp-sync, never hard-coded here: `membership_type`, `recovery_access` (bool),
  `class_access` (bool), `included_coaching_per_week` (int), `included_pt_or_physio_per_week` (int).
- Store them on the member as an `entitlements` snapshot, refreshed on login and daily.
- Never ask a member to use something their membership doesn't include. Missions, bonus points, season counting,
  shop items, milestone rewards and away workouts all check entitlements first.
- What members WITHOUT an entitlement see (hidden, or a paid "try a session" offer) is a per-membership-type
  setting in `membership_rules` that staff control. Default: hidden.
- Members with included sessions (e.g. Gold) get nudges to USE what they already pay for, not to buy more.

## Points and streaks
- Points live in an append-only `points_ledger`. A balance is always a SUM. Never store or update a balance column.
- Every ledger row has a unique `(source_type, source_id)` so the same event can never award twice.
- Week = Monday 00:00 to Sunday 23:59 in the gym's timezone (from `settings.timezone`).
- Only one check-in per member per local day per zone counts towards missions and streaks.
- A weekly streak continues if the core mission (default: 3 check-ins) is met, or the week is holiday-protected.
  The current, unfinished week never breaks a streak.
- All numbers (point values, targets, thresholds, caps) live in the `settings` table, never hard-coded.

## Security
- RLS on every table. Members read and write only their own rows, except community content, which is readable
  by any linked member of the gym. Nothing is readable with the anon key without a session.
- The Supabase service role key is server-only (`import "server-only"`). Never prefix secrets with `NEXT_PUBLIC_`.
- Admin endpoints under `/api/admin/*` require `REWARDS_ADMIN_KEY` (server-to-server from ahp-pulse-web) and
  record the acting staff member's name in an `admin_audit` table.
- Validate every input with Zod. Rate-limit write endpoints and the webhook.
- Uploaded photos go to private Storage buckets, compressed client-side (max 1600px, < 1 MB), served by signed URL.

## Locale
- Australia. Gym timezone is `Australia/Sydney` (stored in `settings.timezone`; never hard-code it in logic).
  Store `timestamptz`, convert for display. en-AU dates. Remember Sydney daylight saving (first Sunday of October
  to first Sunday of April).
- Currency AUD where shown.

## Design
- `design/*.dc.html` are the approved mockups. Match their layout, colours, type, copy and behaviour.
  Names and numbers in them are sample data; real data comes from the database.
- Tokens: background #0E0F12, card #181A20, raised #22252D, line #2A2E37, text #F2F3F5, muted #A3A9B5,
  accent lime #C8F04B, blue #8DB4FF, coral #E8734A. Season (summer) cards: sand #F4EADB, coral #E8734A, teal #3E8E9A.
  Holiday mode theme: sand #F5EFE4, white cards, teal #1F6F7A.
- Fonts: Space Grotesk (headings, numbers), Inter (body). Tap targets at least 44px. Test at 375px wide.
- AHP logo is in `design/assets/`.

## No guessing (read this every session)
- Never invent values: URLs, keys, project refs, member IDs, API shapes, prices or names. If you need one, stop
  and ask Nash, or use a clearly marked placeholder like [ASK NASH: Supabase project ref].
- ahp-sync's API does not exist yet in this repo's world. Only use the endpoint shapes written in the session
  prompt, behind an interface with a mock. Never guess other endpoints or fields.
- Library APIs change. Before using Next.js, @supabase/ssr, Tailwind or shadcn features, check the INSTALLED
  version (package.json / node_modules) and follow the docs for that version. Don't write code from memory of an
  older version (e.g. Tailwind v3 config files, Next.js pages router, synchronous cookies()).
- Only add packages the session prompt lists. Need another one? Ask first and say why.
- Run every command you claim to have run, and paste the real output summary. Never say a check passed without running it.
- Don't build anything outside the current session's scope, even if it seems helpful. Note ideas under
  "Suggestions" in your summary instead.
- Package manager: npm only. Node 20 or newer.

## Conventions
- Writes through Server Actions or route handlers. Pure domain logic in `src/lib/domain/` with no I/O and unit tests.
- Secrets only in `.env.local` and Vercel env vars. Keep `.env.example` up to date (names only).
- Every session ends with: what was built, migrations added, env vars added, how to test it on a phone,
  and anything that needs Nash's decision. Don't start work outside the session's scope.
