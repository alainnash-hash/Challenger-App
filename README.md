# AHP Rewards

Member rewards and retention for Asset Health & Performance. Session 1 provides the
foundation: a dark mobile shell, placeholder destinations, Supabase clients and
schema, gym-local date helpers, an offline-shell PWA and verification tooling.
Session 2 adds email magic-link sign-in, session refresh, a private account page
and sign-out. Email delivery defaults to disabled. Session 3 replaces the Home
placeholder with the approved progress-card layout and honest empty states.
Session 4 adds the Missions weekly/challenges tabs and data-free card layout.
Gym member linking and live rewards data remain later work.

Project rules are in [AGENTS.md](AGENTS.md). The current build brief is
[prompts/session-4-missions-layout.md](prompts/session-4-missions-layout.md), approved mockups
are in `design/`, and checkpoint notes are in [docs/sessions.md](docs/sessions.md).

## Prerequisites

- Node 24, as specified by `.nvmrc`; npm is the package manager.
- A Supabase project in Sydney and permission to link to it.
- Chromium for Playwright: `npx playwright install chromium`.

## Local setup

Run `npm ci` from the repository root. In PowerShell, create the local environment
file without replacing an existing one:

```powershell
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
```

Fill the three required entries directly in `.env.local`. This file is ignored by
Git; `.env.example` contains names and comments only.

| Variable | Purpose |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Publishable key, or legacy anon key |
| `SUPABASE_SECRET_KEY` | Server-only secret key, or legacy service role key |
| `AUTH_EMAIL_ENABLED` | Optional; empty/false disables email requests |
| `AUTH_SITE_URL` | Exact app origin; required before email/sign-out is enabled |

`AHP_SYNC_BASE_URL`, `AHP_SYNC_API_KEY`, `AHP_SYNC_WEBHOOK_SECRET`,
`REWARDS_ADMIN_KEY` and `CRON_SECRET` are reserved for later sessions and can remain
empty. No ahp-sync endpoint or member linking is implemented. Email configuration
is validated separately from database health and never needs the service key.

Start the app with `npm run dev`. The terminal prints the local address. The
service worker registers only in production mode, so use `npm run build` followed
by `npm run start` to test offline support on localhost.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run start` | Serve the production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | Strict TypeScript checking |
| `npm test` | Vitest unit tests |
| `npm run test:watch` | Watch unit tests |
| `npm run e2e` | Build with synthetic config; test Chromium at 375×812 against local fake Auth |
| `npm run icons` | Regenerate four icons from the supplied gym logo |
| `npm run db:types` | Generate public schema types from the linked Supabase project |

Unit tests use synthetic configuration and mocked API calls. All browser tests
now use a loopback-only fake Supabase provider, including its settings fixture.
The actual SDK exercises PKCE cookies, callback, verification, refresh and sign-out;
this does not verify GHL delivery or hosted Auth settings. The test harness rejects
builds containing hosted Supabase URLs and supplies synthetic configuration before
building because Next inlines public variables into server bundles too.

After `npm run e2e`, run `npm run build` again before serving the app against your
real configuration: the test build contains the local fixture URL. Tests never
require real credentials or import gym members. A live read-only health check and
the separate anonymous RLS checker remain owner verification steps.

## Sign-in setup (owner action)

Members sign in with a 6-digit code sent by email. Supabase Auth creates the code
and hands it to this app's send-email hook (`/api/auth/hooks/send-email`), which
delivers it through GoHighLevel from the gym's existing sending domain. No SMTP
or Resend account is used (decided 2026-12-03). Only people who are already GHL
contacts with that email address receive a code; others get nothing, no contact
is created, and the sign-in page answers the same way for both.

Keep `AUTH_EMAIL_ENABLED` empty/false until the steps below are done. The form
shows an unavailable state and the server refuses requests before contacting
Supabase. There is no fake sign-in or production test bypass.

1. In GHL, create a Private Integration token with the scopes
   `contacts.readonly` and `conversations/message.write`. Put it in
   `GHL_API_KEY`, and the sub-account's location ID in `GHL_LOCATION_ID`
   (`.env.local` and Vercel; never in the repo).
2. In Supabase, open Authentication > Hooks, add a **Send Email** hook of type
   HTTPS pointing to `https://<production domain>/api/auth/hooks/send-email`,
   generate its secret, and put that secret (it starts with `v1,whsec_`) in
   `SUPABASE_AUTH_HOOK_SECRET`. Keep the Email provider enabled. While the hook
   is on, Supabase does not use SMTP. Set the email OTP expiry as short as is
   practical (10 minutes suggested) if the project exposes that setting.
3. Apply the rate-limit migration (`20261203020931_rate_limits.sql`); without it
   both sign-in endpoints refuse every request.
4. Set `AUTH_SITE_URL` to the environment's exact origin (HTTPS, no path/query),
   then set `AUTH_EMAIL_ENABLED` to true and redeploy. Requests from other
   origins are rejected; HTTP is accepted only for local development.
5. With the owner's own address (which must be a GHL contact), request a code,
   enter it, then test a wrong code, an expired code, sign-out and a second
   device. iPhone home-screen app behaviour needs a real device check.

Limits: requesting a code is capped at 3 per email and 20 per network per 15
minutes; checking a code at 5 per email and 30 per network per 15 minutes, which
stops anyone guessing a 6-digit code. Supabase Auth applies its own limits too.
The hook accepts only requests signed with the hook secret (Standard Webhooks,
5-minute window), never logs the address or code, and reports delivery failures
to Supabase so the member sees "unavailable" rather than waiting. GHL's API
documents email but not SMS, so codes go by email only for now.

`/account` verifies the user through `getUser()` on the server; cookie contents or
`getSession()` alone never grant access. Auth sign-in is not gym membership: the
page only shows account status, and no member row is created or read. Home is a
public, data-free layout with unavailable totals and a profile button to Account;
Missions has the same data boundary, while Rewards and Community remain
placeholders. Add the linked-member gate and reviewed database grants before
introducing member data.
Sign-out uses a same-origin POST and ends this device's session.

## Home layout

Home follows `design/Main.dc.html` for the streak/points card, weekly check-in
ring, weekday strip and bonus mission layout. Unknown progress is shown as a dash,
not a zero or the mockup's sample values. No season or milestone reward is offered
without confirmed rules and data. Existing Account and Missions links work.

The presentation component validates its inputs with Zod. Unit fixtures exercise
filled, zero, loading, invalid and error states; no fixture is passed by the public
route. Recovery/coaching mission rows are hidden without the corresponding
entitlement. This is a display safeguard, not server authorization or a new API
contract. Real data needs a separate server adapter that verifies an active linked
member, reads settings and sums the ledger. No database calls or email requests
are made by this Home stage.

## Missions layout

Missions follows `design/Missions.dc.html` for the weekly/challenges tabs,
workout area (a quiet card until a coach-set workout exists; the mockup's lime
card is for a real one), core progress card and bonus/challenge sections. Both tabs work with
pointer and keyboard navigation. The public route supplies no member data: core
progress is unavailable and workouts/challenges show honest empty states.

Internal display inputs reuse Home's Zod shapes, entitlement filter and progress
ratio. Test fixtures exercise supplied counts and eligible bonus offers; they are
not connected to the route. No coach assignment, completion, booking, physio,
upload, season or reward claim is implemented. No countdowns, point values or
targets are taken from the sample mockup. Real challenge/workout data and all
write actions need separate reviewed rules, authorization and implementation.

## Supabase migrations and types

The initial migration is `supabase/migrations/20261201075406_init.sql`.
`20261202000939_grant_settings_health_read.sql` adds the owner-approved SELECT grant
on settings `id` and `timezone` for the server role. Changes to the schema belong
in CLI migrations, not the dashboard.

The owner signs into the CLI and supplies the actual project reference:

```text
npx supabase login
npx supabase link --project-ref "<ASK NASH: Supabase project ref>"
```

Create a migration with `npx supabase migration new <name>`. The owner or reviewer
checks the linked target and dry run before applying hosted schema changes:

```text
npx supabase db push --remote --skip-vault --dry-run
npx supabase db push --remote --skip-vault --yes
npm run db:types
```

Supabase CLI 3 uses `--remote` for the linked hosted project; a bare `db push`
targets a local database. Commit migrations and the generated
`src/lib/database.types.ts`. If type generation fails, stop and regenerate before
committing; the brief's shell-redirection command may leave that file empty.

Run the anonymous-access check separately:

```text
npm run check:rls
```

It uses only public configuration and no signed-in session. Every table must
return no readable rows or a PostgreSQL permission denial. A `401` with code
`42501` is an [anonymous privilege denial](https://supabase.com/docs/guides/api/rest/postgrest-error-codes);
invalid-key, missing-table and network errors fail the check. The script never
prints row values.

`/api/health` reads only the singleton settings timezone using the server-only
client. It returns `{ ok: true, db: true, timezone }`, or a generic `503` response
without credentials or database error details. The timezone comes from settings.

If health fails after a successful preview build, open the project's Vercel Logs,
filter to `/api/health`, refresh that endpoint once and find `AHP health check failed`.
The server log contains only the failure stage, recognized configuration variable
names and allowlisted database status/code metadata. It excludes error messages,
URLs, keys and row data; the public response stays generic. A configuration-stage
entry identifies validation/client setup; query-stage status/code metadata separates
database permission/authentication errors from settings/schema or request failures.
Do not change database grants based solely on the generic public response.

## PWA and phone checks

The worker precaches the offline page, icons and immutable CSS/JS/fonts. It
does not cache API/Supabase requests or successful runtime page navigations.
Auth/join/account requests are excluded entirely. Offline navigation on the
placeholder destinations shows the offline page. Cache v2 deletes the older shell
caches; home HTML is no longer precached. Increment the worker cache version
when changing the offline shell's caching contract.

For device review, open the HTTPS Vercel preview on a phone, check all four bottom
navigation items, and confirm nothing hides behind the safe area. In iPhone Safari,
use Share → Add to Home Screen, check the AHP icon and standalone display, then
reopen after one online visit with the connection disabled. Chromium emulation
does not replace this physical iPhone check.

In Vercel, set the three required Supabase variables above for **Production and
Preview**, and confirm **Settings → Functions → Region: Sydney (`syd1`)**. CI uses
marked synthetic placeholders and does not connect to the database. Nash reviews
the preview and merges; implementation work stays on a `codex/` branch.

`outputs/`, Playwright reports and test results are local diagnostics and are not
committed. Keep checkpoint notes in `docs/sessions.md`.
