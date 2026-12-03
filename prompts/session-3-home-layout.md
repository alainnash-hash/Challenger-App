# Session 3 — Home layout and empty states

Nash asked to continue other work while the Resend sending domain is pending.
This small stage uses `design/Main.dc.html` for the Home card layout and tokens.
It is not the missing original Session 3 brief.

- Replace the Home placeholder with the branded progress, check-in and bonus
  mission layout. Keep the existing bottom navigation and Account entry point.
- The public route has no connected member data: show honest unavailable/empty
  states, not sample names, point balances, streaks or attendance.
- Build validated presentation inputs and loading/error states for the future
  server data adapter. Filled states use anonymised unit-test fixtures only.
- Hide recovery/coaching mission offers without the corresponding entitlement.
  Do not offer paid trials, physio, milestone rewards or seasons without their
  confirmed rules/data. Add no fake booking/season links.
- Make no email/provider changes, ahp-sync calls, database reads/writes or
  migrations. Add no packages or environment names. Leave real data wiring and
  linked-member authorization to a separate reviewed stage.
- Test zero/unknown/invalid values, safe progress clamping, entitlement filtering,
  keyboard focus, reduced motion and no horizontal scroll at 375/390/1440px.
- Run lint, typecheck, Vitest, build and fixture-only Playwright. Open a review PR
  without merging. Checkpoint notes belong in `docs/sessions.md`.
