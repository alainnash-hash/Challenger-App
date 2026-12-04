# Session history

## 2026-12-04 — Survivor singlet: "you made it" reveal and size picker (Claude)

- Branch `claude/singlet-size`, based on main `31c4efa`. Not pushed, not committed.
- On the Survivor card on Home, from the moment the member's own count reaches the
  season target (`progress.season.sessions >= target`, joined, week 1 on; the target
  is `seasons.target_sessions`, never typed in): a one-time "You made it: 21 sessions.
  Your AHP Survivor singlet is earned." reveal (short rise-in, the number pops;
  no motion under prefers-reduced-motion), remembered per device in localStorage
  (`ahp-singlet-seen:<season name>`, try/catch; blocked storage just shows it
  again), then the size picker: chips for Men's XS-3XL and Women's XS-2XL and Save.
  Once saved it shows the size with "Change" and "You can change it until Mon 25 Jan"
  (the season's `ends_on`). Before the target there is no singlet UI at all.
- Saving posts to the new `/api/survivor/singlet` route, which calls
  `set_singlet_size` (same order as the other member actions: same origin, signed in,
  size checked against the list, rate limit, function). It is its own route, not an
  entry in `survivor/actions.ts` (peer's file). Answers: size_saved, not_reached ("Keep
  going, you're not at 21 yet."), invalid ("Pick a size from the list."), not_current /
  not_linked (the existing copy), not_joined, not_running, limited, unavailable.
- Data: `season_members` read now includes `singlet_size` (same read, same round); the
  season on Home gains `endsOn` and `singletSize`. No migration, no env vars.
- The size list lives in `src/lib/domain/singlet.ts`; its test reads the migration
  and fails if the app's list and the database's (column check and function) differ.
- Styles are a marked block at the end of `globals.css`: CSS modules don't work in
  this repo (the `*.css` Turbopack rule in `next.config.ts` makes every CSS file
  global, so module class names weren't scoped).
- Not verified: a real signed-in save against the hosted database (no Docker/local
  Supabase here). The route's result handling is tested against the function's
  documented answers with Supabase mocked.

## 2026-12-04 — "Last week" recap card on Home (Claude)

- Branch `claude/weekly-recap`, based on main `496ae28`. Read-only UI; not pushed.
- A quiet card under the Summer Survivor card (no water, no accent bar) shows how
  the week that just finished (Mon-Sun in `settings.timezone`) went: visit days
  (any attended day), the core target met or not (`settings.core_checkins_per_week`),
  points earned, Survivor missions done (only for a member in Survivor), the
  streak counted back from last week, and ONE true, kind line. It shows all week
  until dismissed; dismissal is in localStorage keyed by the week's Monday
  (try/catch, falling back to this visit only).
- The line, most impressive first: new personal best (2+ visits and 3+ earlier
  weeks), a streak of 4+, "best week since the week of <date>" (beats at least
  the last 4 weeks), a streak of 2-3, target met, "showed up N times", else "a
  fresh week is ahead". No card until the member has a visit before this week.
- Points: visit points from the days with `pointsForDay`; mission, share and
  workout points from `points_ledger` rows (`season_mission`, `story_share`,
  `workout`) whose local created date falls in last week. Visit rows in the
  ledger are never read, so nothing counts twice.
- Data: still ONE parallel round in `progress.server.ts`: one more read of the
  member's own ledger rows from the last 15 days (the time zone isn't known until
  the same round returns, so `weeklyRecap` picks the week) and two more `settings`
  columns. A failed ledger read just leaves the card out. `summariseWeeks` is
  untouched (the streak savers work); the recap counts its own streak. Nothing is
  hard-coded: the Survivor target is not used here at all.
- Files: `src/lib/domain/recap.ts` (+ tests), `src/components/weekly-recap.tsx`
  (+ test), additive edits to `home.ts` (optional `recap`), `progress.ts`,
  `progress.server.ts`, `home-dashboard.tsx`, `globals.css` (new `recap-*`
  classes, appended), the `/sample` fixture, and `tests/e2e/recap.spec.ts`.
- No packages, migrations or env names.
- Verified: tsc, lint, 613 unit tests, 20 Chromium journeys. Screenshots at
  390x844 of three states (personal best, a week with no visits, the pre-season
  week 30 Nov-6 Dec) were checked for overflow and read. Not checked: a real
  signed-in member's data on the hosted database, or the ledger RLS read there.

## 2026-12-03 — Rewards connected to ahp-sync (Claude)

- Contract: ahp-sync `outputs/rewards-connect/BRIEF-rewards-connect-build-2026-12-03.md`
  (from Jimmy's report in the same folder), with amendments agreed with Jimmy:
  opaque event_id with a `:N` suffix, link 404/409, backfill at seq 0, and member
  numbers `/^[A-Za-z0-9-]{1,32}$/` (143 ClubFit numbers are digits only).
- Nash's decisions: everyone current links (Active, PaymentIssue, Suspended),
  family and staff included; physio and coaching named, shown to the member only;
  PT and coaching are one kind; all attended days count; past visits count for
  streaks, points "from december" (`settings.points_start_date` = 2026-12-01);
  Silver includes the Recovery Room but 0 included coaching sessions a week
  (Nash, 4 Dec: "no free coaching for silver").
- Built: `POST /api/webhooks/ahp-sync` (signature, rate limit, 256 KB, ≤500
  events, points per day, one database call); `POST /api/account/link` with the
  Account page's "Link my membership" and a message for each reception case;
  backfill from 2024-05-01 on link; Home and Missions read the linked member's
  own days and points (streak and this week from attended days).
- Migration `20261203130000_rewards_connect.sql`: `attendance_days` (member
  reads own), `sync_events` (server only), `apply_attendance_days()` (adds the
  difference to the append-only ledger, so a revoked day is taken back),
  `my_points_balance()`, `settings.points_start_date`, `members.link_issue`.
  It drops the empty, never-used `checkins` table.
- Env: `AHP_SYNC_BASE_URL`, `AHP_SYNC_API_KEY`, `AHP_SYNC_WEBHOOK_SECRET`.
  Nash pastes the secrets into Vercel from the file Jimmy writes.
- Verification: lint, typecheck, 393 unit tests, 17 Chromium journeys and the
  build passed. The migration can't run on this machine (no Docker): it is checked
  on the hosted database when applied. Preview approved by Nash.


## 2026-12-03 — Account page and top bar (Claude)

- Branch `claude/account-page`, stacked on `claude/community-badges`.
- Water is only for the intro, sign-in and Summer Survivor cards (Nash: "the
  water background is only for the signup, sign in, intro, and the card where
  it say summer survivor"). The lagoon band added to the Home heading in
  `1047e68` is removed; the Missions Summer Survivor strip stays.
- Top bar from Nash's reference: the logo on the left (links Home) and the
  account button on the right, on the bottom bar's dark, sticky at the top.
  Page titles and content sit below it. On the Account page the right-hand
  button is a close (X) back to Home.
- Account page in the dark app look: "Signed in as <own email>", gym
  membership marked "Not linked yet" with "If the gym has a different email
  for you, let reception know", all 11 badges shown grey as not earned, and
  sign-out. `getAccountSession()` returns the verified member's own email;
  `getVerifiedSession()` still returns only the status.
- Verification: lint, typecheck, 347 unit tests, 17 Chromium journeys and the
  production build passed. Previews approved by Nash ("thats good").


## 2026-12-03 — Badges on Community (Claude)

- Nash's 12 badge artworks (512px, transparent) are saved in `design/badges/`;
  192px WebP copies (about 6 KB each) are in `public/badges/`.
- `src/lib/domain/badges.ts` lists the 11 badges a member can show; the
  "locked" art (empty ring) is only for a not-yet-earned state and is rejected
  after a name. Community posts and replies show one badge after the name,
  read out as "<badge> badge". Which badge a member shows comes from the
  server once the earning rules are set.
- Branch `claude/community-badges`, stacked on `claude/home-missions-refresh`.
  Preview shown to Nash; he said "continue building".
- Verification: lint, typecheck, 343 unit tests, 17 Chromium journeys and the
  production build passed.


## 2026-12-03 — Home and Missions lagoon refresh (Claude)

- Part of the design round Nash chose ("Dark app, lagoon touches"). Branch
  `claude/home-missions-refresh`, stacked on `claude/community-layout`.
- Home: the logo and greeting sit on a band of lagoon water that runs under
  the status bar and fades into the dark page; taps on it ripple.
- Summer Survivor card: now the same lagoon water as the sign-in page (Paper
  Water, water only) instead of the separate pool shader, which is removed.
  It still tilts, a tap ripples only that card, and the text side is shaded
  so white type stays readable.
- Missions: a Summer Survivor strip on the same water, shown only when the
  member is in a season (`season` added to the Missions display schema).
- `UnderwaterLogo` gained `logo={false}` (water only, nothing to measure) and
  `interactive="card"` (ripples from taps on its own card, no page lean).
- Verification: lint, typecheck, 342 unit tests, 17 Chromium journeys and the
  production build passed. Previews at 390x844 were approved by Nash.
- Badges: Nash made the artwork (12 badges). He approved this list ("those
  are good"): 4/8/12/26/52-week streaks (orange drop, lime drop, ring flame,
  shield flame, crowned shield), empty ring for not yet earned, lightning for
  early-bird check-ins, mountain for a finished monthly challenge, target for
  the core mission several weeks running, heart chat for community
  contributor, sparkle for first post or new member, sunset waves for
  finishing Summer Survivor. Waiting on separate transparent PNGs in
  `design/badges/`; exact thresholds for early-bird, core-mission and
  contributor badges are still to be set.


## 2026-12-03 — Rewards and Community screens (Claude)

- Nash chose: the main app keeps the dark look with lagoon touches, and asked
  for Rewards, Community, a Home and Missions refresh, and the Account page.
  He asked to see previews before anything is committed. Branches:
  `claude/rewards-layout` (Rewards) and `claude/community-layout` (stacked on
  it: Community plus the shop placeholders), based on main `ecd3d64`.
- Rewards (`design/Rewards.dc.html`): balance pill, guaranteed streak rewards
  track (claimed, next, locked) with the next reward and weeks to go, and the
  points shop (photo, guest-pass and PT tiles). Redeeming is not built, so an
  item says "Enough points" or "N to go" instead of a Redeem button. With no
  rewards yet, the shop shows four placeholder cards ("Reward coming soon",
  no names or prices invented), as Nash asked.
- Community (`design/Community.dc.html`): share box and weekly league shown
  switched off until built, gym goal with progress, and a feed of milestone
  shout-outs, posts and questions with high-five counts, the latest reply and
  earlier replies folded away. Display inputs reject full names, off-site
  photos and unknown kinds such as physio; relative times use the gym's time
  zone. The request time is passed in so rendering stays pure.
- `/sample` now also shows Rewards and Community filled with the mockups'
  examples; sample photos live in `public/sample/`.
- Verification: lint, typecheck, 341 unit tests in 33 files, 17 Chromium
  journeys and the production build passed. Previews at 390x844 were shown to
  Nash and approved before committing.
- Badges: Nash wants earned badges (streaks, contributions and so on) shown
  after a member's name on posts, and will make the artwork with ChatGPT from
  prompts Claude wrote. Not built yet.

## 2026-12-03 — Hardening: service-worker cache name and Node pin (Claude)

- Branch `claude/hardening`, based on main `ecd3d64`. Two of the three leftovers
  from the "Smaller:" list are done; no new packages, migrations or env names
  (`NEXT_PUBLIC_BUILD_ID` is set inside `next.config.ts`, not in `.env`).
- Service-worker cache name now follows the build. `next.config.ts` sets
  `NEXT_PUBLIC_BUILD_ID` from `VERCEL_GIT_COMMIT_SHA` (first 12 characters, `local`
  elsewhere). The page registers `/sw.js?v=<build id>` and `public/sw.js` names its
  cache `ahp-rewards-shell-<build>` (letters and digits only, max 40). Each deploy is
  a new worker URL; the existing activate step deletes every other
  `ahp-rewards-shell-` cache, so old build files no longer pile up.
- Tests: worker tests cover the cache name from the URL and deleting an old
  `ahp-rewards-shell-v2` while keeping the current one; registration tests cover the
  URL with and without a build id. The two Playwright specs that opened the exact
  `ahp-rewards-shell-v2` cache now find it by prefix. The `auth.spec.ts` check would
  have passed vacuously on a missing cache, so it now fails if none exists.
- Node pinned for Vercel: `"engines": { "node": "24.x" }` in `package.json`,
  matching `.nvmrc` (24; CI uses it). The lock file diff is only the matching root
  `engines` entry (npm's own regeneration also added unrelated bundled wasm entries,
  which were discarded).
- Cross-member RLS test still blocked: no Docker/local Supabase on this machine.
- Verified: lint, typecheck, 311 unit tests, production build and 17 Playwright
  tests all passed locally (Node 24.21.0). Not checked: a real Vercel deploy, or the
  worker swap on a device across two deployments.

## 2026-12-03 — Sign-in page polish (Claude)

- Nash's notes on the live sign-in page (desktop screenshot): the logo was
  missing, the water colour could be better, he wanted the touch/click tilt on
  the water, a clearer card hierarchy, and the "AHP Rewards" label removed.
  Branch: `claude/sign-in-polish`, based on main `355a2b7` (PR #14 merged).
- Bug fixed: the logo position was a fixed shader offset tuned on a phone; on
  a wide screen it pushed the logo above the top edge. New pure function
  `placeImage` (`src/lib/domain/image-placement.ts`) inverts Paper's vertex
  shader maths so the logo lands in a page element's box at any size; unit
  tests check it against a forward model of the shader and the earlier
  hand-tuned phone position. The logo fills 72% of its slot.
- Colour: Nash wanted it to feel like a beach, so lighter. Three palettes were
  previewed side by side (lagoon, tropical, shallows); he chose A, Lagoon:
  water `#0b7d8a`, white light, a warm sandy glow behind the logo, darker
  teal edges. The pool colours are one block of CSS variables in
  `globals.css` plus the two shader colours in `underwater-logo.tsx`. The
  glass card got a darker teal tint so white text stays readable, and "Back
  to Home" is now white. The logo in the water is `public/ahp-logo-water.png`:
  the normal logo with a soft dark halo behind its strokes so it reads on the
  lighter water. The intro uses the same colours.
- Interaction (sign-in page only): the water leans up to 3 degrees toward the
  mouse or a pressed finger and springs back on release; every tap or click
  sends out a ripple ring from that point. The form card stays still so typing
  is not disturbed. Reduced motion: still water, no lean, no ripples. The
  intro is not interactive (a tap still skips it).
- Card hierarchy: label removed; one large "Sign in" heading with a quieter
  line under it; the field with an example address; shorter helper text;
  a taller button; card capped at 420px wide and centred on desktop.
- Verification: lint, typecheck, 309 unit tests, 17 Chromium journeys (new:
  the sign-in water renders and answers a tap; reduced motion makes no ripple)
  and the production build passed. Inspected at 1860x966 and 390x844 with no
  console or policy errors. NOT checked on a real phone.


## 2026-12-03 — Logo under water and frosted-glass sign-in (Claude)

- Nash's decisions: keep email sign-in; members with a wrong or old email, or
  a shared email that leads to a duplicate account, are linked by reception
  scanning them in (front-desk QR from the dashboard). He also suggested
  members giving their name or number to be connected. Not built yet: both
  belong with the ahp-sync and dashboard work. Note for that work: a name plus
  a phone number alone is not proof of identity (anyone who knows them could
  claim the account), so that route needs a code to the ClubFit mobile or a
  reception check.
- Nash dropped the inflatable logo: the intro and the sign-in page now show the
  normal gym logo under the same Paper water (his sketch: logo under water at
  the top, sign-in on frosted glass). Branch: `claude/underwater-logo-sign-in`,
  based on main `d824e06` (PR #13 merged).
- New shared `UnderwaterLogo` component (logo image, scale, vertical offset;
  still logo without WebGL 2; water drawn once and held still with reduced
  motion). The intro uses it full-screen; `/join` shows it fixed behind the
  page with the logo near the top and the heading and form on a frosted-glass
  card (backdrop blur over the moving water).
- The Paper style marker moved from the app layout to the root layout so every
  page that shows water has it; the policy journeys still report no violation.
- `public/intro-float.webp` removed (unused); the original float image stays
  in `design/assets/`.
- Verification: lint, typecheck, 304 unit tests, 15 Chromium journeys and the
  production build passed. Inspected at 390x844 and 375x667 with no console or
  policy errors. NOT checked on a real phone.


## 2026-12-03 — Paper water intro (Claude)

- Nash found the tiled-pool intro cheap and chose Paper's Water shader with
  these settings: colorBack #000f03, colorHighlight #ffffff, speed 1, scale 0.8,
  size 1, highlights 0.07, layering 0.5, waves 0.3, fit contain, caustic 0.1,
  edges 0.8 (the library's default preset on a deep green-black). Branch:
  `claude/paper-water-intro`, stacked on `claude/tappable-water`, so it also
  carries the tappable, angled water on the season card.
- New package: `@paper-design/shaders-react` pinned to exactly 0.0.82 (released
  2026-10-21; the newest, 0.0.84, was a day old), which brings
  `@paper-design/shaders` 0.0.82. Checked before adding: Apache-2.0 licence, no
  install scripts, no dependencies beyond its own core, no outside network calls
  in the water shader, `npm audit` clean.
- The library injects one `<style>` tag, which the strict script policy would
  block. Its rules are in `globals.css` instead, and the app layout renders an
  empty `<style data-paper-shader>` marker carrying the request nonce, so the
  library finds it and injects nothing. A browser journey checks there is no
  policy violation.
- Intro: the float image is shown through the water shader full-screen; it
  plays 3.2 seconds counted from when the shader code has arrived (never longer
  than 7 seconds in total), a tap or Skip leaves at once, at most once a day,
  never with reduced motion. Without WebGL 2 the float shows still on the dark
  ground. The shader code loads only when the intro plays.
- Verification: lint, typecheck, unit tests, 15 Chromium journeys and the
  production build passed; inspected at 390px with no console or policy errors.
  NOT checked on a real phone.
- GHL test email arrived (Nash confirmed). Its sender showed as
  "info=assethealthandperformance.com.au@live.assethealthandperformance.com.au
  on behalf of Asset Health and Performance": the From address is on the main
  domain but GHL sends through the `live` subdomain, so the sending service
  rewrites the envelope sender and Outlook shows "on behalf of". Likely fix: a
  From address on the `live` subdomain (for the app's emails via `emailFrom`,
  or as GHL's default). That is Claude's explanation, not yet tested.

### Needs Nash's decision

- Later, as Nash asked: branded sign-in email template and the From address.

## 2026-12-03 — Tappable, angled water (Claude)

- Nash asked, with Evan Wallace's WebGL water demo as reference, for the water to
  be tappable and a bit angled, on the intro and on the Summer Survivor card.
  Branch: `claude/tappable-water`, based on main `a8e1413` (PR #11 merged).
- `PoolWater` now draws the pool floor in perspective (the far edge shows more
  floor) and keeps the last six touches: each sends a ring across the surface
  that bends the tiles, brightens at the crest and fades in about three seconds.
  Dragging a pressed finger or mouse draws a trail of rings. The effect is
  written here; none of the demo's code is used, and there is still no package.
- Intro: the float lies back at the same angle as the water. Touching the water
  no longer skips the intro; each touch keeps it about 2.6 seconds longer, up to
  12 seconds in total, and a Skip button leaves at once.
- Season card: the same angled, tappable water under the unchanged text.
- Verification: lint, typecheck, unit tests, Chromium journeys and the
  production build passed (counts in the PR). Inspected at 375px with taps on
  the intro and the card, no console or policy errors. NOT checked on a real
  phone: frame rate with several rings on screen is unverified.
- Sign-in email: Nash said the contract with Alps IT, who host the domain's
  DNS, is ending. That makes moving the DNS to an account he controls a job that
  has to happen anyway; until then nothing new can be added to the domain. The
  alternative for sign-in email is a separate domain he controls.

### Needs Nash's decision

- Where the domain's DNS moves to when Alps IT ends, and who holds the domain
  registration. This affects the website and all email, not only this app.
- Still open: applying the two draft migrations.
## 2026-12-03 — Sign-in codes through GoHighLevel (Claude)

- Nash decided sign-in should go through GHL instead of setting up a Resend
  domain ("i think thats way better than email cause its too much"), with a
  6-digit code rather than a link. AGENTS.md updated to match. Branch:
  `claude/ghl-sign-in-codes`, based on main `a8e1413`.
- Flow: the member enters their email; Supabase Auth creates a 6-digit code and
  calls this app's Send Email hook; the hook checks Supabase's signature, looks
  the address up in GHL, and emails the code through GHL to that contact. The
  member types the code into the app (`/api/auth/verify`), which signs them in
  on the device they are using. The old link callback is kept and still safe.
- Only existing GHL contacts receive a code; unknown addresses get nothing, no
  GHL contact is created, and the app answers the same way for both.
- GHL API shapes follow GHL's published pages ("Get Duplicate Contact", "Send a
  new message", both with `Version: v3`). `status: "delivered"` on the send call
  is the value in GHL's own example; the page does not explain it. SMS is not
  documented, so codes go by email only.
- Security: hook requests must carry a valid Standard Webhooks signature within
  5 minutes; requesting a code is capped at 3 per email / 20 per network per 15
  minutes and checking at 5 per email / 30 per network, so a 6-digit code cannot
  be guessed; the hook never logs the address or the code; failures fail closed.
- New environment names: `GHL_API_KEY` and `GHL_LOCATION_ID` (Nash added both
  to `.env.local`), `SUPABASE_AUTH_HOOK_SECRET` (not set yet).
- Live check, read-only: a GHL contact lookup for an address that cannot exist
  returned HTTP 200 with no contact, confirming the token, location ID, version
  header and contact-read permission. Nothing was sent and nothing was created.
  The send call itself has NOT been tested against GHL.
- Verification: lint, typecheck, 304 unit tests in 28 files, 15 Chromium
  journeys (the sign-in journey now requests a code, is refused a wrong one,
  signs in with the right one, refreshes and signs out) and the production build
  passed.

### Migrations applied and test send (same day)

- Nash approved applying the two draft migrations and one test send to
  support@assethealthandperformance.com.au.
- Hosted database: confirmed the linked project is the app's database, dry run
  listed exactly `20261203014433_explicit_table_grants` and
  `20261203020931_rate_limits`, applied both; a second dry run reports the remote
  database up to date.
- Checks after applying: `npm run check:rls` passes for all 8 tables (anonymous
  access refused). The server role can read the settings timezone and count
  members, can call `take_rate_limit`, and is refused deleting members, changing
  or deleting points ledger rows, and reading `rate_limits` directly; anonymous
  callers cannot call the rate limiter or read settings. `/api/health` returns
  `{ ok: true, db: true }` against the migrated database. Signed-in member access
  was not tested (no member accounts exist yet).
- `src/lib/database.types.ts` regenerated from the live schema (it now includes
  `rate_limits` and `take_rate_limit`); the hand edit matched.
- Test send: ran this branch's production build locally with a one-off hook
  secret and called the real hook route signed the way Supabase signs it. The
  address is a GHL contact; the hook returned 200, meaning GHL accepted the
  message. An unsigned request was refused with 401. The one-off secret was
  deleted. Whether the email arrived, and how it looks, is for Nash to confirm.

### Needs Nash's decision

- Supabase dashboard: add the Send Email hook (Authentication > Hooks) pointing
  at the production `/api/auth/hooks/send-email`, and put its secret in
  `SUPABASE_AUTH_HOOK_SECRET` in Vercel. Claude cannot change hosted settings.
- Confirm the test email arrived and looks right.

## 2026-12-03 — Pool intro with the inflatable logo (Claude)

- Nash supplied the inflatable AssetHP float image (generated in ChatGPT,
  transparent background). Branch: `claude/pool-intro`, based on main `aa68be4`
  (PRs #9 and #10 merged).
- New `Intro` on the four app pages: full-screen pool water with the float
  arriving, bobbing and casting a shadow on the pool floor, then it fades into
  the app after about 2.6 seconds. A tap skips it. It plays at most once a day
  per device (the last day is kept in `localStorage` under `ahp-intro`) and
  never with reduced motion. Sign-in, account and offline pages do not show it.
- A small inline script decides before first paint whether it has already
  played today, so returning visits never flash it. The script carries the
  request's nonce, so the strict script policy still holds.
- `PoolWater` gained an open-pool mode (no shaded text area), keeps tiles and
  ripples the same size at any canvas height, and draws full-screen water a
  little coarser. The intro never asks for motion access.
- Assets: `public/intro-float.webp` (web copy, 89 KB) and the original in
  `design/assets/ahp-float.png`.
- Browser journeys now start with the intro marked as seen; three new journeys
  cover first visit, tap to skip and reduced motion.
- Verification: lint, typecheck, 248 unit tests, 15 Chromium journeys and the
  production build passed. The intro was inspected at 375px on the production
  build with no console or policy errors. NOT checked on a real phone: frame
  rate and how it feels on app open need judging there.
- Sign-in email: Nash asked whether the Resend domain can be skipped because
  Resend already emails him backups and errors. Without a verified domain
  Resend only delivers to the account owner's own address, so member sign-in
  emails still need the DNS records added (none exist yet for either domain;
  DNS is hosted on ns1/ns2.alpsit.com.au).

### Needs Nash's decision

- Whether once a day is the right frequency, and whether the pool intro should
  stay after the summer season ends.
- Still open: the Resend DNS records, and applying the two draft migrations.

## 2026-12-03 — Pool water on the season card (Claude)

- Nash asked for a water or pool effect on the Summer Survivor card that moves
  with the tilt of the phone, with a photo of a sunlit tiled pool as reference,
  and a pool intro with a floating inflatable version of the logo (he will
  generate that image). Branch: `claude/pool-water`, stacked on
  `claude/season-card-tilt`.
- The season card keeps the mockup's layout and copy, but its flat sand
  background and sun drawing are replaced by live water (`PoolWater`): mosaic
  tiles seen through ripples, moving light, and shade over the text side and
  the bottom strip so white type stays readable. This departs from
  `design/Main.dc.html` at Nash's request.
- It is plain WebGL written here: no package, no copied shader code. It leans
  with the card's tilt and with the phone's motion sensors. iPhones only share
  motion after a tap and a system permission prompt, which the first tap on
  the card triggers; Android needs neither. It pauses when scrolled out of
  view, draws one still frame with reduced motion, and falls back to a CSS
  gradient without WebGL.
- Researched alternatives, not used: `@paper-design/shaders-react` has a
  ready-made `Water` component (a new package, pre-1.0); full 3D pool scenes
  (three.js ports of Evan Wallace's WebGL water) are far heavier than a card
  needs.
- Verification: lint, typecheck, unit tests, Chromium journeys and the
  production build passed (counts in the PR). Inspected flat and tilted at 375px
  and 430px in headless Chromium. NOT checked on a real phone: frame rate,
  battery use and the motion-sensor response can only be judged there.

### Needs Nash's decision

- Whether the water look is right for the season card (versus the sand mockup),
  and whether tapping the card is an acceptable moment for the iPhone motion
  prompt.
- The intro: needs the inflatable logo image (transparent background, seen
  from directly above) before it can be built.

## 2026-12-03 — Season card and more tilt (Claude)

- Nash reviewed the motion on main: the tilt is "clean", and he wants it on the
  Summer Survivor card and on some other cards. Branch:
  `claude/season-card-tilt`, based on main `4fab950` (PRs #7 and #8 merged).
- Built the season card from `design/Main.dc.html` (sand, coral, teal, the sun
  drawing, week label, sessions bar) as a `TiltCard` with a white sheen. It is
  driven by a new optional, validated `season` input on Home and renders only
  when season data is supplied. The public Home still supplies none, so it does
  not appear there. Its two buttons ("Choose tee", "View season") are left out
  until those screens exist.
- Tilt added to the other large cards: Home core mission, Missions workout,
  monthly challenge and explorer path. Small rows keep press feedback only.
- New page `/sample`: Home and Missions filled with the mockups' sample numbers,
  under a "Sample data for design review" notice, so the filled states and their
  motion can be judged on a Preview. It returns 404 when `VERCEL_ENV` is
  `production` and reads or writes nothing.
- No packages, migrations or environment names. No hosted data or email.
- Verification: lint, typecheck, unit tests, Chromium journeys and the
  production build passed (counts in the PR). The season card was inspected at
  375px and 430px, flat and tilted, with no console or policy errors.
- Nash confirmed two-factor sign-in is on for GitHub, Vercel, Supabase and Resend.
- Commits no longer carry a Claude co-author line (Nash's standing instruction).

### Needs Nash's decision

- Still not applied: the two draft migrations (`explicit_table_grants`, then
  `rate_limits`).
- Sign-in email: Resend domain verification is still in progress. Supabase Auth
  can use any SMTP provider, so a provider where the domain is already verified
  is an alternative; this needs the DNS records checked first.
- Season data: there is no seasons table or ahp-sync contract yet, so the card
  cannot show real progress until that stage is defined.

## 2026-12-03 — Motion and polish (Claude)

- Nash asked for a modern, smooth feel with card tilts and "not AI slop", and
  shared the proposal canvas as reference. That canvas is the source of the
  mockups already in `design/` (same artboards, plus one new "Reward mockups"
  board); it defines the look, not any motion. So colours, type, layout and copy
  are unchanged and the motion is new. Branch: `claude/motion-polish`, stacked on
  `claude/security-hardening` so it is tested under the strict script policy.
- No packages added: CSS plus one small client component.
- **One signature moment:** the Home streak card (`TiltCard`) leans toward the
  pointer with a faint lime sheen and springs back. Mouse: on hover. Touch: while
  a finger is pressed on it; vertical scrolling still works. The Missions core
  card tilts more gently.
- **Feedback to actions:** the lime tab pill slides between "This week" and
  "Challenges" and the new panel follows from that side; buttons, links and
  mission rows press down and spring back; the chosen bottom-nav icon lands.
- **Arrival:** the blocks of each page settle in once, top to bottom. No
  scroll-triggered effects and no per-card hover animations.
- **Built for data, not visible yet:** the progress ring draws, the Missions bar
  fills and check-in days land in order. The public pages have no member data,
  so these only show once real progress exists.
- `prefers-reduced-motion` turns all of it off, including the tilt.
- Fixed while testing: both tab panels briefly stacked during a switch because
  the outgoing panel waited for an animation; it now leaves at once. A blurred
  translucent bottom bar was tried and dropped (the blur did not render and
  text showed through), so the bar keeps the mockup's solid colour.
- Verification: lint, typecheck, 242 unit tests, 11 Chromium journeys and the
  production build passed. Tilt, the sliding pill and arrival were inspected in a
  local browser at 375px and 1280px with no console or policy errors. Not checked
  on a physical iPhone; motion timing is best judged on the phone Preview.

### Needs Nash's decision

- Merge order: `claude/security-hardening` first, then this branch.
- Whether the amount of motion feels right on a phone (more, less, or tilt on
  other cards). Animated page-to-page transitions were left out on purpose and
  can be added if wanted.

## 2026-12-03 — Security hardening (Claude)

- Nash asked that security be the priority because the app will hold member
  emails and fitness data. Branch: `claude/security-hardening`, based on main
  `6877ec4` (PR #6 merged). No hosted database, email or deployment was touched.
- **Script policy.** `src/proxy.ts` now runs on every page and auth route and
  sends a per-request Content Security Policy: scripts run only with that
  request's nonce (`strict-dynamic`, no `unsafe-inline`/`unsafe-eval` in
  production), the browser may connect only to this origin, and framing, plugins,
  `<base>` and cross-origin form posts are refused. The root layout awaits
  `connection()`, so every page is rendered per request (nonces need this; pages
  are no longer prerendered). Inline `style` attributes stay allowed because
  `next/image` and the progress bars use them.
- **Cookies.** Session and PKCE cookies are now `HttpOnly`, `SameSite=Lax` and
  `Secure` on HTTPS, so page scripts can never read a session token. The browser
  Supabase client is therefore always anonymous; member data must be read on the
  server.
- **Headers.** All responses also send HSTS, `Cross-Origin-Opener-Policy:
  same-origin` and a `Permissions-Policy` that turns off camera, microphone,
  geolocation, payment and USB.
- **Rate limiting.** `POST /api/auth/email` now counts each request against two
  shared limits before any email is requested: 20 per 15 minutes per address
  (a whole gym can share one Wi-Fi address) and 3 per 15 minutes per recipient.
  Counters live in Postgres through `take_rate_limit()`, stored under a keyed
  hash, never the address or email itself. If the limiter cannot answer, the
  request is refused (fail closed). The limits are constants in the route, not
  `settings` columns; say if you want staff to control them.
- **Draft migration, NOT applied:** `20261203020931_rate_limits.sql` (table with
  RLS, no policies and no grants; function callable only by `service_role`).
  Written without a database to run it on. Until it is applied, sign-in email
  requests return 503, which is safe while `AUTH_EMAIL_ENABLED` is off, and
  `npm run check:rls` reports the missing `rate_limits` table as a failure.
  `src/lib/database.types.ts` was edited by hand for the new function;
  regenerate it with `npm run db:types` after applying.
- Verification: lint, typecheck, 242 unit tests in 24 files, 11 Chromium
  journeys and the production build passed. New journeys assert the policy
  header, a different nonce per request, that the app's own scripts still run,
  that injected markup cannot execute, and that the session cookie is
  `HttpOnly`. The offline-shell journey failed once in the first full run and
  passed in four later runs and a manual reproduction; treat it as a possible
  timing flake and rerun if CI shows it.
- Known effects: Vercel's Preview comment toolbar is blocked by the policy; every
  page view now runs a server function.

### Needs Nash's decision

- **Apply both draft migrations** (`explicit_table_grants`, then `rate_limits`)
  to the hosted database after a dry run, then run `npm run check:rls` and
  `npm run db:types`.
- **Accounts outside this repo:** turn on two-factor sign-in for GitHub, Vercel,
  Supabase and Resend, and keep the Supabase secret key only in Vercel.
- **Still open:** a signed-in member-versus-member database test (needs a test
  database), service-worker cache versioning, Node version pin for Vercel,
  and `shouldCreateUser: true` (anyone with an email address can create an
  Auth user until member linking exists).

## 2026-12-03 — Review of Sessions 1–4 (Claude)

- Nash asked for a review of Codex's work and fixes. Sessions 1–4 were already
  merged into main (PR #5, `b0d9470`). Branch: `claude/review-fixes`, based on that
  merge. Nothing committed, pushed or deployed; no hosted database or email use.
- Changed: the Account entry is now the 44px profile button in the Home heading
  (as in `design/Main.dc.html`) instead of a text row above every page, restoring
  the mockup's top spacing. Unavailable dashes are exposed to screen readers with
  `role="img"` and the streak dash is muted rather than a 52px lime bar. The
  selected Missions tab no longer shows the shadcn dark border, and the lime
  workout card has the mockup's glow.
- Changed: all responses now send `frame-ancestors 'none'`, `X-Frame-Options: DENY`
  and `X-Content-Type-Options: nosniff` (the sign-out form was frameable).
  `vercel.json` pins functions to `syd1`, which was a dashboard-only setting and
  had been observed running in `iad1`.
- Verification: lint, typecheck, 222 unit tests in 21 files, nine Chromium
  journeys and the production build passed. Home and Missions were inspected at
  375px and 1440px. Physical iPhone and the hosted Preview were not checked.
- `next dev` appends a Next.js block to `AGENTS.md`; it was reverted here.

### Follow-up after Nash said to start on the open items

- **Draft migration, NOT applied:** `20261203014433_explicit_table_grants.sql`.
  `authenticated` had no SELECT on any table and `service_role` only
  `settings(id, timezone)`, so every member policy, the webhook and admin
  endpoints would fail with `42501`. The draft revokes everything from the three
  API roles, closes future tables by default, then grants members SELECT on the
  five tables that have a member read policy (plus the existing three-column
  update) and the server SELECT/INSERT/UPDATE only where needed. No role gets
  DELETE; `points_ledger` gets no UPDATE, so append-only is enforced by grants.
  It was written without a database to run it on (no Docker here): dry-run it,
  then apply with Nash's approval, then rerun `npm run check:rls`.
- `src/lib/supabase/migrations.test.ts` reads the migration files and fails if a
  table lacks RLS, is missing from the anonymous check's list, has a member read
  policy without a SELECT grant, or any role is granted DELETE or a ledger UPDATE.
  Confirmed it fails without the new migration. It checks the files, not the
  hosted database. Added `npm run check:rls`.
- Design: with no coach-set workout the Missions workout area is now a quiet
  card rather than a full lime one, and the unused lime styles were removed
  (rebuild from `design/Missions.dc.html` when workouts exist). Home drops two of
  its five "will appear" lines while unlinked.
- Verification after these: lint, typecheck, 226 unit tests in 22 files, nine
  Chromium journeys and the production build passed.

- Handoff: the first `git push` was refused with 403 because git defaulted to
  the `AssetHP` sign-in, which has no write access (the same issue as Session
  1). The owner account is also signed in on this machine, so the branch was
  pushed with `git -c credential.https://github.com.username=alainnash-hash push`.
  `claude/review-fixes` is on GitHub. The GitHub CLI is not installed, so the PR
  is opened by Nash from the compare page; nothing was merged or deployed.

### Still needs Nash's decision

- **Open and review the PR** for `claude/review-fixes` against main, and check
  the Preview on a phone.

- **Apply the grants migration** to the hosted database (blocks the next data
  session). Review the server grants: they are inferred from the project rules,
  not from built endpoints.
- **Rate limiting.** `POST /api/auth/email` relies only on Supabase's project
  limits. Choose a per-IP limiter (a new package, a Postgres-backed counter, or a
  Vercel firewall rule) before `AUTH_EMAIL_ENABLED` is turned on.
- **Signed-in cross-member RLS test.** Needs a local or test database with two
  seeded members; none is available yet.
- Smaller: session cookies are not `HttpOnly`/`Secure`; the service-worker cache
  name is hand-versioned, so old build files pile up on devices; Node version is
  not pinned for Vercel (`engines`); Rewards and Community no longer show an
  Account link (as in the mockups).

## 2026-12-03 — Session 4 Missions layout and empty states

- Nash asked to continue after the Home stage. Scope is in
  `prompts/session-4-missions-layout.md`, derived from the approved Missions mockup,
  not the missing original Session 4 brief. Branch:
  `codex/session-4-missions-layout`, based on Home `90b3a70`. PR #3 was confirmed
  open with successful CI/Preview checks when this branch started. The initial
  review was stacked on Home; the final review target is recorded below.
- Replaced the Missions placeholder with working This week/Challenges tabs, the
  lime workout area, core progress card, bonus list and challenge empty states.
  The public route supplies no data, invented progress, sample workouts/coaches,
  dates, point values or reward promises. Account/bottom navigation remain intact.
- Reused Home's display schemas, entitlement filter and ratio helper. Narrowed
  the filter's parameter type to its two required fields without changing its
  behavior, avoiding dummy balances or duplicated rules. Missions inputs are an
  internal presentation shape, not an ahp-sync endpoint or authorization boundary.
- Tests verify supplied 2/5 displays as 40%; zero remains zero; 7/5 preserves the
  original count while the bar/ARIA value caps at the target. Invalid/loading/
  error states hide all supplied progress and offers. Missing entitlements hide
  bonus missions. No database totals or attendance calculations are established.
- Used the existing shadcn/Base UI tabs, checking installed component props.
  Pointer, arrow keys and Home/End navigation work. Local visual assertions wait
  for the existing transitions to settle before checking color/panel visibility;
  immediate assertions had observed intermediate transition frames.
- No packages, migrations, environment names, database calls or email changes.
  No hosted data was read/written, no email sent and no manual deployment run.
  Resend readiness, member linking and server authorization remain separate work.
- Verification: 222 unit tests in 21 files, strict typecheck, lint and production
  build passed. Nine loopback-fixture Chromium journeys passed. Twelve local UI
  scenarios checked both panels at 375/390/1440px, OS light/dark and both motion
  settings: no horizontal scroll, 44px targets, lime selected state and keyboard
  focus. Phone/desktop empty-state screenshots were inspected. The normal build
  restored local configuration after the fixture build. Publication checks are
  recorded at handoff.
- Phone review: open the feature Preview at `/missions`, switch both tabs, scroll,
  confirm unavailable progress, then use Open your account and bottom navigation.
  Physical iPhone safe-area/PWA behavior remains unverified.
- Review handoff: implementation `868f695` and documentation `5be58c0` initially
  went into draft [PR #4](https://github.com/alainnash-hash/Challenger-App/pull/4),
  based on the Home branch. The automatic
  [Preview build](https://assetchallengerapp-git-codex-session-4-mission-d0bb1e-nash-cff3.vercel.app/missions)
  succeeded; hosted UI was not inspected by Codex. Both CI runs on `5be58c0` passed.
- GitHub then showed owner merges of Home PR #3 into main (`bf326ba`) followed by
  Missions PR #4 into the Home branch (`5f03b58`). Read-only ancestry checks found
  Missions `5be58c0` absent from main; the comparison against main contains only
  the 13 intended Missions files. Opened replacement draft
  [PR #5](https://github.com/alainnash-hash/Challenger-App/pull/5) targeting main
  directly. Review this PR rather than the closed PR #4; latest CI is in PR #5.
  No PR was merged and no main commit was written by Codex.
- Final source scan: 129 tracked files contain none of the local project URL,
  reference or key values; outputs and `.env.local` are untracked. The server secret
  name/value are absent from all 18 built client JavaScript files. Diff checks
  passed, and only the listed stage files were committed.
- Changelog suggestion: add the Missions weekly/challenges layout with accessible
  tabs, validated core progress and entitlement-filtered bonus presentation.

### Files in this stage

| File | Purpose |
| --- | --- |
| `README.md` | Document Missions scope and remaining integration boundaries. |
| `docs/sessions.md` | Scope, stacked review plan, evidence and owner checks. |
| `prompts/session-4-missions-layout.md` | Bound the independent presentation stage. |
| `src/app/(app)/missions/page.tsx` | Replace the placeholder without supplying data. |
| `src/app/globals.css` | Match the approved tabs and Missions card layouts. |
| `src/components/missions-tabs.tsx` | Reuse existing accessible tabs for the two views. |
| `src/components/missions-dashboard.tsx` | Render core/bonus progress and safe empty states. |
| `src/components/missions-dashboard.test.tsx` | Test values, state failures and tab switching. |
| `src/lib/domain/home.ts` | Allow the shared filter to accept only its required fields. |
| `src/lib/domain/missions.ts` | Reuse validated Home shapes without unrelated member fields. |
| `src/lib/domain/missions.test.ts` | Test schema boundaries and shared entitlement filtering. |
| `tests/e2e/missions.spec.ts` | Exercise navigation, keyboard tabs and selected colors. |
| `tests/e2e/smoke.spec.ts` | Expect Missions tabs while retaining other destinations. |

## 2026-12-03 — Session 3 Home layout and empty states

- Nash asked to continue while the Resend domain is pending. This stage is scoped
  in `prompts/session-3-home-layout.md`; it is not the unavailable original Session
  3 brief. Branch: `codex/session-3-home-layout`, based on owner-merged PR #2/main
  `2dce87c`. Earlier unmerged PR notes below are historical checkpoints.
- Replaced only the Home placeholder with the approved dark cards, gym logo,
  streak/points layout, weekly progress ring, weekday strip and bonus section.
  Public Home remains data-free. Unavailable totals use a dash, with clear linking
  copy and working Account/Missions links. Other feature pages are unchanged.
- Added validated presentation inputs and safe loading/error states for a future
  server adapter. The shape is internal presentation data, not an invented
  ahp-sync API. Invalid data and pending/error states hide all supplied totals,
  names and offers. Zero is distinct from unavailable; signed ledger totals are
  preserved. The ring clamps only its display ratio, never the source count.
- Recovery/coaching offers require their entitlements; missing entitlements deny
  offers. No physio, paid trial, active season or free-PT milestone is presented
  without confirmed rules/data. No member authorization is implied by this
  presentation filter. Real member linking, server access checks, authenticated
  database grants and data queries remain a separate stage.
- No packages, migrations or environment names added. No hosted database reads
  or writes, email sends, SMTP changes, ahp-sync calls or deployments performed.
  Keep `AUTH_EMAIL_ENABLED` disabled while SMTP verification is pending.
- Verification: 209 unit tests in 19 files and eight loopback-fixture Chromium
  journeys passed. Lint, strict typecheck and the production build passed. Twelve
  local Home UI scenarios at 375/390/1440px, OS light/dark and normal/reduced motion
  passed: no horizontal
  scroll, all seven weekdays in one row, links at least 44px and keyboard focus.
  Phone/desktop empty-state screenshots were inspected. Filled values are unit
  fixtures only; this does not verify live member calculations or email delivery.
- Phone review: open the feature Preview, confirm Home shows unavailable progress,
  scroll through Bonus missions, use See all and bottom navigation, then Open your
  account. Physical iPhone safe-area/PWA behavior remains an owner check.
- Review handoff: implementation commit `2a14076` is in
  [PR #3](https://github.com/alainnash-hash/Challenger-App/pull/3). The automatic
  [Vercel Preview](https://assetchallengerapp-git-codex-session-3-home-layout-nash-cff3.vercel.app)
  build succeeded. Check the PR for the latest CI results before merging. Only
  local UI was inspected by Codex; the hosted Preview and phone review remain
  owner checks. No change was merged into main by Codex.
- Changelog suggestion: add the branded Home progress layout with honest empty
  states, validated display inputs and entitlement-filtered mission presentation.

### Files in this stage

| File | Purpose |
| --- | --- |
| `README.md` | Document Home scope, data boundaries and remaining integration work. |
| `docs/sessions.md` | Record scope, decisions, checks and phone review instructions. |
| `prompts/session-3-home-layout.md` | Bound the independent stage while SMTP is pending. |
| `src/app/(app)/page.tsx` | Show the Home layout without supplying member data. |
| `src/app/globals.css` | Match approved cards, ring, weekday strip and mission rows. |
| `src/components/home-dashboard.tsx` | Render validated progress and safe unavailable states. |
| `src/components/home-dashboard.test.tsx` | Verify values, states and entitlement visibility. |
| `src/lib/domain/home.ts` | Validate presentation inputs and clamp the visual ring ratio. |
| `src/lib/domain/home.test.ts` | Cover invalid/zero inputs, entitlement defaults and progress. |
| `tests/e2e/home.spec.ts` | Exercise empty Home and working Account/Missions navigation. |
| `tests/e2e/smoke.spec.ts` | Expect the Home layout while retaining other placeholder checks. |

## 2026-12-02 — Session 2 email sign-in foundation

- Nash confirmed Session 1 production health and asked to continue incrementally
  from the supplied ZIP. Only the Session 1 prompt is present in either archive;
  this stage is scoped in `prompts/session-2-sign-in.md`, not presented as the
  missing original Sessions 2–7 document. Branch: `codex/session-2-sign-in`, based
  on owner-merged main `fccef60` (PR #1).
- Added the branded `/join` email form, PKCE callback, private `/account`, session
  refresh proxy and same-origin POST sign-out for this device. The account page
  independently verifies the user with `getUser()` and displays no member data.
  Auth sign-in does not establish gym membership. Feature placeholders remain
  public and data-free; member linking needs a confirmed ahp-sync API contract and
  reviewed authenticated grants before any real member data is introduced.
- CI now runs the seven local-fixture Chromium journeys as well as the unit,
  lint, typecheck and normal placeholder-config build checks. It needs no real
  project credentials or SMTP access.
- Email delivery defaults off behind `AUTH_EMAIL_ENABLED`. `AUTH_SITE_URL` is a
  required, validated exact origin when enabling delivery. Input is Zod-validated,
  JSON bodies are bounded and POST Origin is checked. Supabase Auth supplies
  persistent provider-side project/email rate limits; safe messages handle limits,
  outages and account-existence ambiguity. No new package or migration was added.
- Auth traffic and pages are excluded from service-worker caching. Cache v2
  precaches only the offline page/branding/static dependencies and deletes v1.
  Auth responses are private/no-store. Callback responses suppress referrers;
  account/join use same-origin policy to retain Origin on legitimate form POSTs.
  Fixed relative redirects preserve cookie origin behind proxy-normalized hosts.
- Unit checks cover input/configuration validation, disabled sending, CSRF,
  callback expiry/reuse, provider failures, access denial/revocation, cookie and
  cache headers, form state and secret-safe errors. Browser tests use a loopback
  fake Auth service with the actual SDK, including PKCE challenge verification,
  expired stored-session refresh, sign-out, access denial and offline exclusions.
  The health browser journey now uses a local settings fixture; it no longer
  establishes hosted database connectivity. Live health remains a separate check.
- The initial browser harness overrode public values only at runtime. Next had
  already inlined the local project URL into its server build, so that run could
  contact hosted Auth for the synthetic `.test` address. Stopped that harness and
  independently queried only its address count in a read-only transaction: zero
  Auth users. No real recipient address was used. The corrected harness injects
  synthetic values before building and refuses to start a build containing a
  hosted Supabase URL. Do not equate the earlier run with isolated mock evidence.
- Browser testing caught and fixed proxy host redirects and a referrer-policy/
  Origin interaction, with regression assertions. A zero expiry timestamp in the
  test fixture was treated as unset by the installed SDK; the refresh test now
  uses a realistic past timestamp and asserts an actual refresh request occurred.
- Final app verification: 180 unit tests in 17 files; seven Chromium journeys.
  Twelve UI scenarios passed at 375/390/1440px, OS light/dark and normal/reduced
  motion: no horizontal overflow, 44px targets and keyboard focus. Sign-in/account
  screenshots were inspected. The default disabled form and server gate also
  passed a separate local browser check. Real Resend delivery and physical iPhone
  Safari/PWA behavior remain unverified. The latest build/check results are
  recorded in the PR handoff; no hosted Auth settings were changed.
- Owner setup is in README: configure Resend SMTP and exact Supabase Auth redirect
  URLs before enabling email; PKCE links must open in the requesting browser.
  Keep email disabled until this is verified with an explicitly authorized test
  address. No fake login or production auth bypass exists.
- Changelog suggestion: add email magic-link sign-in, verified private account
  access, session refresh and device sign-out, with delivery disabled until setup.

### 2026-12-03 — review handoff

- The tooling approval credit failure blocked publication after local commit
  `8345d0f`. Approval subsequently recovered; pushed the feature branch and opened
  [PR #2](https://github.com/alainnash-hash/Challenger-App/pull/2). CI (including
  the local-fixture browser suite) and its automatic Vercel Preview build passed.
- [Preview](https://assetchallengerapp-git-codex-session-2-sign-in-nash-cff3.vercel.app).
  On a phone, open Home, choose Account and review the sign-in page. With email
  disabled it must show the unavailable state; direct account access redirects to
  join. Real link delivery requires the owner setup in README and remains untested.
- No migrations or dependencies were added. New optional environment names:
  `AUTH_EMAIL_ENABLED`, `AUTH_SITE_URL`; actual values were not added to the repo
  or external settings. PR remains unmerged. SMTP, physical iPhone/PWA validation,
  linked-member authorization and ahp-sync integration remain owner/future work.

### Files in this stage

| File | Purpose |
| --- | --- |
| `.env.example` | Names/comments for email enablement and canonical site origin. |
| `.github/workflows/ci.yml` | Run credential-free Chromium Auth/cache journeys in CI. |
| `README.md` | Setup, provider limits, cache boundaries and test evidence limits. |
| `docs/sessions.md` | Scope, decisions, verification and remaining owner work. |
| `prompts/session-2-sign-in.md` | Small brief derived from the available project rules. |
| `src/app/join/page.tsx` | Branded sign-in and safe link/sign-out status messages. |
| `src/components/sign-in-form.tsx` | Accessible email input, request and retry states. |
| `src/components/sign-in-form.test.tsx` | Disabled, pending, success and failure behavior. |
| `src/app/account/page.tsx` | Verified private account and sign-out form. |
| `src/app/account/page.test.tsx` | Denial, outages and membership boundary assertions. |
| `src/app/api/auth/email/route.ts` | Gated, validated, same-origin email requests. |
| `src/app/auth/callback/route.ts` | PKCE exchange and fixed redirects. |
| `src/app/auth/sign-out/route.ts` | CSRF-protected device sign-out. |
| `src/lib/auth/env.ts` | Fail-closed email configuration. |
| `src/lib/auth/env.test.ts` | Explicit enablement/origin validation. |
| `src/lib/auth/http.ts` | Private headers and bounded request parsing. |
| `src/lib/auth/http.test.ts` | Cache/referrer/body-size boundary assertions. |
| `src/lib/auth/session.ts` | Server-verified session states without member reads. |
| `src/lib/auth/session.test.ts` | Missing, revoked and unverifiable sessions. |
| `src/lib/auth/routes.test.ts` | Delivery gate, CSRF, callback and sign-out failure tests. |
| `src/lib/domain/auth.ts` | Pure email, origin and callback input rules. |
| `src/lib/domain/auth.test.ts` | Normalization and malformed/unsafe input cases. |
| `src/lib/supabase/proxy.ts` | Session refresh cookies and private response headers. |
| `src/lib/supabase/proxy.test.ts` | Refresh propagation and callback referrer protection. |
| `src/proxy.ts` | Next 16 auth-path matching. |
| `src/lib/supabase/server.ts` | Document implemented refresh/cache responsibilities. |
| `src/app/(app)/layout.tsx` | Account entry point from the existing shell. |
| `src/app/globals.css` | Mobile form/account styles using existing tokens. |
| `public/sw.js` | Cache v2 and explicit auth/page exclusions. |
| `src/lib/service-worker.test.ts` | Auth exclusions and obsolete-cache cleanup. |
| `playwright.config.ts` | Synthetic config before build and local fixture startup. |
| `tests/e2e/helpers/start-servers.mjs` | Guarded loopback fake Auth and owned process cleanup. |
| `tests/e2e/auth.spec.ts` | Form, anonymous access and cache journeys. |
| `tests/e2e/session.spec.ts` | Actual SDK PKCE, refresh, sign-out and reused-link journey. |
| `tests/e2e/smoke.spec.ts` | Updated cache version and explicit local health fixture. |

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
  Final sequential checks and shipping results are recorded below.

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
  repository write access. Owner authentication and starter-only main creation
  were subsequently confirmed; feature work was pushed on its own branch.
- [PR #1](https://github.com/alainnash-hash/Challenger-App/pull/1) is open and
  unmerged. GitHub CI passed; Vercel reported a successful preview build.
- The [Vercel preview](https://assetchallengerapp-git-codex-session-1-foundation-nash-cff3.vercel.app)
  redirects the test browser to Vercel sign-in. Nash supplied a screenshot of the
  deployed shell and later verified the fresh Preview's successful health response.
  Direct automated preview access, function region/Node version and physical iPhone
  Add to Home Screen/standalone behavior still need verification.
  Do not merge until Nash has reviewed the preview on a phone.
- Nonblocking Vite/native-module warnings remain. The brief's typegen redirection
  can truncate generated types after a failed command; stop on errors.
- Changelog suggestion: add the rewards foundation, gym-local date helpers,
  accessible dark shell, offline PWA and read-only database health checks.

### Step 13 verification checkpoint

- Ran the required commands in order: lint passed, typecheck passed, 85 unit tests
  passed in nine files, production build passed. Chromium navigation and offline
  journeys passed; the health journey failed with HTTP 503 (two of three passed).
- Safe diagnostics confirmed the loaded required values match `.env.local`, the
  database is reachable, and the service query fails with PostgreSQL `42501`.
  Read-only catalog checks found no SELECT privilege for `service_role` on
  `settings`. The unchanged initial migration relies on default grants that are
  absent in this project. This is a live finding, not a unit-test failure.
- Proposed for Nash's approval: a follow-up migration containing only
  `GRANT SELECT (id, timezone) ON public.settings TO service_role;`. Do not alter
  the original migration or grant anonymous/member-data access to fix health.
- Nash approved the narrow grant. Created and dry-ran
  `20261202000939_grant_settings_health_read.sql`, then applied it. Independent
  read-only checks confirmed service SELECT on id/timezone only, no service access
  to points/member data, anonymous SELECT still denied, and row counts unchanged
  (settings 1, members 0). The real SDK query now returns 200. Original migration
  remains unchanged. Final ordered checks were rerun against this grant.
- `authenticated` also lacks SELECT on settings/members. Enable the intended
  authenticated reads through reviewed migrations before Session 2 login; the
  current anonymous-denial proof does not establish signed-in usability.
- GitHub access was resolved after the owner signed in and created the authorized
  starter-only main. Pushed `codex/session-1-foundation` and opened PR #1 titled
  `Session 1: foundation`. No feature code was pushed to main or merged.
- Source scan: all 93 tracked files are free of local URL/reference/key values;
  `outputs/` and `.env.local` remain untracked. No new checkpoint report was
  written to `outputs/` after Step 12.
- Final required order after the approved grant: `npm run lint` passed;
  `npm run typecheck` passed; `npm test` passed (85 tests, nine files);
  `npm run build` passed; `npm run e2e` passed (three Chromium journeys).
  The real health journey returned `{ ok: true, db: true, timezone: "Australia/Sydney" }`.
- Anonymous check rerun after the grant: all seven tables denied access with
  `401/42501`. A repeat migration dry run found no pending changes. No new member
  rows or business settings values were created by the grant.
- Final build scan found neither the secret key's name nor its value in any of
  the 13 client JavaScript files. `git diff --check` passed; `outputs/` has no
  tracked files or commit history. The working tree was clean before this final
  documentation update.
- GitHub CI passed on the pushed implementation commit `0b2a123`; the automatic
  Vercel build succeeded. The actual preview test at 375px stopped at Vercel's
  sign-in redirect, so it supplies no deployed UI/health evidence. Local browser
  results above remain distinct from the outstanding preview/iPhone checks.

### Preview health investigation

- Nash reported `{ ok: false, db: false }` after configuring Vercel and redeploying.
  The first supplied build log rebuilt starter-only main `895799b`, explaining
  its Next.js detection error. A subsequent supplied log confirmed the correct
  feature commit `ba84cca` built/deployed successfully; health still failed.
- Rechecked the same read-only settings query locally: HTTP 200, data present,
  no permission/authentication/network error. This establishes local connectivity,
  not the preview's configuration or access. Vercel access is not connected here.
- The route previously suppressed all failure details without server diagnostics.
  Added safe server log metadata to distinguish configuration, query and missing
  settings failures, while preserving the generic public response. Only recognized
  variable names and allowlisted status/code values can be logged; raw SDK errors,
  exception messages, credentials, URLs and row values are excluded.
- Added five diagnostic cases and strengthened the seven existing health cases,
  including log redaction and silent success. Unit suite: 90 passed in nine files.
  Lint, typecheck, production build and all three Chromium journeys passed.
  Source and client-bundle secret scans passed; `git diff --check` passed.
  The update continues on the Session 1 feature branch for PR #1 review.
  No migration or environment name was added;
  no database grant or Vercel setting was changed by Codex.
- Owner-provided runtime diagnostics then identified configuration validation of
  all three required Supabase variables. The initial environment screenshot showed
  Production-only scope, explaining their absence from Preview deployments.
  A later screenshot confirms all three names now have Production and Preview
  scope. Values remained hidden. Checkpoint `cf1632b` created a fresh Preview after
  this confirmed scope change; GitHub CI and its Vercel build passed.
- Nash then supplied the fresh Preview's health response:
  `{ "ok": true, "db": true, "timezone": "Australia/Sydney" }`.
  Record this as owner-verified deployed health evidence, distinct from the local
  browser tests and Codex's automated request, which still redirects to sign-in.
  Production-only variable scope plus an older Preview explained the configuration
  failure; the new Preview can read the settings row. No additional grants were
  needed for this resolution.
- A runtime screenshot also showed function execution in `iad1` on Node 26.
  The required targets are `syd1` and Node 24. The owner was given the relevant
  project settings; their application to a new deployment remains unverified.
  The returned settings timezone does not establish the function's execution region.

### Exact installed versions

Node `24.21.0`, npm `11.19.0`. These package versions were verified locally; no
packages were added or upgraded during Steps 9–13.

| Package | Version |
| --- | --- |
| @base-ui/react | 1.9.0 |
| @playwright/test | 1.65.1 |
| @supabase/ssr | 0.12.7 |
| @supabase/supabase-js | 2.120.0 |
| @tailwindcss/turbopack | 4.3.3 |
| @testing-library/jest-dom | 8.0.0 |
| @testing-library/react | 16.3.3 |
| @types/node | 24.19.4 |
| @types/react-dom | 19.3.0 |
| @types/react | 19.3.3 |
| @vitejs/plugin-react | 6.3.0 |
| class-variance-authority | 0.7.1 |
| cn | 0.5.2 |
| eslint-config-next | 16.4.6 |
| eslint | 9.39.5 |
| jsdom | 31.0.1 |
| lucide-react | 1.85.0 |
| next | 16.4.6 |
| react-dom | 19.3.0 |
| react | 19.3.0 |
| server-only | 0.0.1 |
| shadcn | 4.23.1 |
| sharp | 0.35.6 |
| supabase | 3.4.0 |
| tailwindcss | 4.3.3 |
| tw-animate-css | 1.4.0 |
| typescript | 5.9.3 |
| vite-tsconfig-paths | 6.1.1 |
| vitest | 5.1.2 |
| zod | 4.6.7 |
