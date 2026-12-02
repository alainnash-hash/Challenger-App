# Session 2 — email sign-in foundation

This small brief follows Nash's instruction to continue incrementally from the
supplied ZIP. It is not the missing original Sessions 2–7 document.

## Scope

- Add a branded email magic-link form at `/join`, a PKCE callback, a private
  `/account` page, session refresh and sign-out for this device.
- Verify the user with Supabase Auth on the server before rendering the account
  page. A signed-in Auth user is not a linked gym member. Show no member data or
  membership entitlement claims. Existing feature placeholders contain no data.
- Keep email delivery disabled unless `AUTH_EMAIL_ENABLED` is explicitly true
  and `AUTH_SITE_URL` is a valid configured origin. Use Supabase Auth's provider
  rate limits, strict input validation and same-origin POST checks.
- Treat Resend SMTP as not ready until Nash confirms it. Do not send real email,
  create real users, change hosted Auth settings, or apply database migrations.
- Use synthetic/mocked delivery for unit and browser tests. Add no packages.
- Keep auth responses out of caches and exclude auth traffic from the service
  worker. Match the existing dark shell's tokens, fonts, logo and tap targets.

## Verification and handoff

- Test successful request/callback/sign-out, expired/invalid links, invalid input,
  provider failures/rate limits, CSRF, session revocation and cookie/cache handling.
- Test the form in Chromium at 375px, plus 390px/1440px, OS themes, keyboard and
  reduced motion. Do not equate mocked delivery with real SMTP verification.
- Run lint, typecheck, unit tests, build and browser tests. Open a review PR into
  main without merging. Keep checkpoint notes in `docs/sessions.md`.
- Nash must configure Resend SMTP, exact Auth redirect allowlists and the two
  new environment names before enabling email. PKCE links must open in the same
  browser that requested them; physical iPhone/PWA behavior needs a real check.

## Deferred

Member linking/entitlements and authenticated database grants need their own
reviewed brief and confirmed ahp-sync API contract. Missions, points, rewards,
community and seasons remain later work. `design/SignUp.dc.html` is seasonal tee
selection and does not specify an email sign-in screen.
