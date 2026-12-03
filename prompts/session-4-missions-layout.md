# Session 4 — Missions layout and empty states

Nash asked to continue after the Home stage while email setup remains separate.
This incremental brief uses `design/Missions.dc.html`; it is not the missing
original Session 4 prompt. Stack this branch on the unmerged Home PR for review.

- Replace only the Missions placeholder with the approved weekly/challenges tabs,
  coach-workout area, core progress card and bonus/challenge sections.
- Keep the public route data-free. Show unavailable progress and honest empty
  states, never sample workouts, coaches, point values, dates or reward promises.
- Reuse Home's validated display shapes, entitlement filter and progress ratio.
  Filled progress is exercised only by anonymised local test fixtures. This is
  internal presentation data, not a new ahp-sync API contract.
- Hide recovery/coaching offers without their entitlements. Implement no physio,
  paid trials, booking, workout completion, proof upload or season/reward claims.
  Do not add buttons or links that pretend these unimplemented actions work.
- Add no packages, environment names, database calls, migrations or email changes.
  Real data wiring and linked-member authorization remain a separate stage.
- Test empty/zero/invalid/loading/error progress, entitlement visibility, mouse
  and keyboard tabs, and responsive layouts at 375/390/1440px across OS themes and
  reduced motion. Run lint, typecheck, unit tests, build and fixture-only Playwright.
- Record checkpoints in `docs/sessions.md`, open a review PR against the Home
  branch, and do not merge or deploy. The owner merges Home first, then reviews
  Missions against main.

Handoff update: the owner merged Home into main, then merged Missions into the
Home branch. Those Missions commits are absent from main. The replacement review
PR therefore targets main directly; do not merge it on the owner's behalf.
