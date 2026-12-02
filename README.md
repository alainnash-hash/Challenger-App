# AHP Rewards

Member rewards and retention for Asset Health & Performance. Session 1 provides the
foundation: a dark mobile shell, placeholder destinations, Supabase clients and
schema, gym-local date helpers, an offline-shell PWA and verification tooling.
Member login and rewards features belong to later sessions.

Project rules are in [AGENTS.md](AGENTS.md). The current build brief is
[prompts/session-1-foundation.md](prompts/session-1-foundation.md), approved mockups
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

`AHP_SYNC_BASE_URL`, `AHP_SYNC_API_KEY`, `AHP_SYNC_WEBHOOK_SECRET`,
`REWARDS_ADMIN_KEY` and `CRON_SECRET` are reserved for later sessions and can remain
empty. No ahp-sync endpoint or member login is implemented in Session 1.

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
| `npm run e2e` | Build/start and test Chromium at 375×812 |
| `npm run icons` | Regenerate four icons from the supplied gym logo |
| `npm run db:types` | Generate public schema types from the linked Supabase project |

Unit tests use synthetic configuration and mocked API calls. The E2E health test
makes a read-only settings request and requires the three real local Supabase
entries. No test imports members or sends messages.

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
node --env-file=.env.local scripts/check-rls.mjs
```

It uses only public configuration and no signed-in session. All seven tables must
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

The worker precaches anonymous shell HTML, icons and immutable CSS/JS/fonts. It
does not cache API/Supabase requests or successful runtime page navigations.
Offline navigation shows the offline page. Increment the worker cache version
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
