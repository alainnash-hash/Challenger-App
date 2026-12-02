# Session history

## 2026-12-02 — Session 1 foundation

- Branch: `codex/session-1-foundation`. Instructions: `prompts/session-1-foundation.md`.
- Steps 1–8: imported approved rules/designs, scaffolded Next.js, added the requested
  dependencies, validated public/private environment separately, and added typed
  Supabase clients. Applied `20261201075406_init.sql` exactly as supplied, after a
  dry run. Independent read-only SQL confirmed RLS on all seven tables, anonymous
  SELECT denied, one settings row, and zero rows in the other six tables.
- Settings were verified as `Australia/Sydney`, core target 3, points 10/15/50/200,
  and holiday cap 28 days. Authenticated member UPDATE rights cover only nickname,
  leaderboard visibility and photo consent. No real member fixtures were created.
- The initial 31 mocked tests belong to Step 4 (`env.test.ts`: 7,
  `env.server.test.ts`: 6), Step 5 (`clients.test.ts`: 8) and Step 8
  (`rls-check.test.ts`: 10). They verify configuration, credential/cookie boundaries
  and the checker; they do not establish signed-in member isolation or UI behavior.
- Step 9: pure `Intl` date conversion and Monday week calculation, with 26 tests
  covering Sydney DST transitions, Sunday boundaries, leap/year changes and invalid
  input. Full suite: 57 passed. Commit `de3557e`.
- Step 10: Inter/Space Grotesk, approved dark tokens, gym logo, placeholder pages,
  safe-area-aware four-item navigation, active state and keyboard focus. Full suite:
  61 passed. Twelve Chromium scenarios passed at 375/390/1440px, both OS themes and
  both motion preferences, with no horizontal overflow and targets at least 44px.
  Phone/desktop screenshots were visually inspected. Commit `fc13464`.
- Step 11: generated 192/512/maskable/Apple icons, manifest and production-only
  service worker. Icon dimensions/backgrounds and identical rerun output verified.
  A browser check caught missing relative CSS font dependencies; fixed and covered
  by a regression assertion. Fresh Chromium then rendered the styled offline
  fallback with fonts cached. Runtime pages, API requests and Supabase traffic are
  excluded from caching. Full suite: 78 passed. Commit `875e885`.
- Step 12: added the dynamic Node health route, unit failure tests, Chromium
  navigation/offline/health journeys, secret-free CI and repository documentation.
  All 85 unit tests, lint, typecheck and production build passed. A typecheck without
  generated `.next` types passed, and the CI YAML parsed with its expected checks.
  Final sequential checks and shipping results are recorded below when completed.

### Decisions and compatibility adjustments

- Use Node 24 from `.nvmrc` in CI. Installed Vitest 5 requires Node 22.12, 24 or
  newer supported releases; the prompt's Node 20 CI example is incompatible.
- Use the installed shadcn default `base-nova` with neutral/CSS variables; the
  older `default` style is deprecated. No dependency versions changed in Steps 9–12.
- Public `env.ts` is separate from `env.server.ts`, which begins with `server-only`.
- Supabase CLI 3.4.0 generates `config.jsonc` and uses `--remote` for linked hosted
  migration/type commands. No real URL, project reference or key is committed.
- Disable the scaffold's optional Cache Components/partial prefetch settings to
  retain the brief's explicit `force-dynamic` health semantics. Root layout props
  are explicit React types so a fresh checkout can typecheck before Next generates
  route types.
- `/outputs/` was already ignored before Step 9; no tracked files or commits touch
  it. From Step 12 onward, checkpoint notes live here. Local scripts/screenshots
  remain ignored diagnostics.

### Open checks and owner actions

- Member login, cross-member authenticated RLS tests and all rewards features are
  later sessions. No new migration or environment variable names were added in
  Steps 9–12. Actual values remain in ignored `.env.local`.
- Nash explicitly authorized creating a starter-only `main` from `895799b` as the
  PR base. Initial push failed: GitHub authenticated as `AssetHP`, which lacks
  repository write access. Owner authentication/main creation remains pending.
- Vercel preview URL, project region/env setup and physical iPhone Add to Home
  Screen/standalone behavior still require verification. Do not merge until Nash
  has reviewed the preview on a phone.
- Nonblocking Vite/native-module warnings remain. The brief's typegen redirection
  can truncate generated types after a failed command; stop on errors.
- Changelog suggestion: add the rewards foundation, gym-local date helpers,
  accessible dark shell, offline PWA and read-only database health checks.
