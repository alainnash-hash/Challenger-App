# Bring a friend v2 (app part) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Members get a code and QR that a friend scans to leave their details; the app stores the invite, hands it to the sync, and pays the member +200 when the sync confirms the friend joined and stayed 14 days. Everything ships switched off until the sync and dashboard are ready.

**Architecture:** One migration replaces the v1 `referrals` table with `referral_codes` and `referral_invites`, plus security-definer functions: member functions (code, own list), a service-role function for the public friend form, and service-role functions for the sync (pull, step) and the staff (reward-due list, given/undo). Next.js routes wrap them: a public `/r/[code]` page and `/api/referral-invite` POST, sync routes under `/api/admin/referral-invites`, and the existing `/api/admin/referrals` routes re-pointed to the new states. The QR is rendered server-side as SVG with `qrcode`.

**Tech Stack:** Next.js 16, React 19, Supabase Postgres (RLS, security-definer RPCs), Zod 4, Vitest with PGlite (`(await migratedDb()).db` from `scripts/pglite-db.mjs`), `qrcode` (new, approved), `jsqr` and `sharp` (already present) to decode the QR in tests.

**Spec:** `docs/superpowers/specs/2026-12-17-bring-a-friend-v2-design.md` (approved: Nash, 17 Dec, "start building").

## Global Constraints

- Points on joining: **+200**, from `settings.referral_join_points` (default 200). No points for a visit or trial.
- Pay only on `confirmed`: the friend is still on a full membership 14 days after joining (`joined_on + 14 <= today` in the gym's timezone).
- One ledger row per paid invite: `source_type 'referral'`, `source_id = <invite id>`, public, counted on the day it is paid. `ledger_points` needs no change.
- Invites expire 60 days after creation; email and mobile are erased on `joined` and on `closed`. The friend's first name stays for the member's list.
- First open invite for an email or mobile wins. A friend's email equal to the referrer's own is stored as `not_new`.
- The app never names the gym's reward, never says a friend wasn't new, never sends an email or SMS.
- The friend form shows the same thank-you for every outcome (stored, duplicate, self, card off).
- Everything is behind `settings.referral_card_on` (default `false`). While off: no codes are created, the cards don't render, `/r/<code>` shows "This invite link isn't valid", and nothing is stored.
- Code: 8 characters from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`; link `<AUTH_SITE_URL or https://assetchallengerapp.vercel.app>/r/<code>`.
- Names: 1–40 characters each, the `refer_friend` letters rule `^[[:alpha:]][[:alpha:] .'-]*$`, whitespace collapsed.
- Mobiles: Australian mobiles only, stored as `+614XXXXXXXX`.
- Bring the Fam (+150) is untouched and separate. Welcome back (+30) is untouched.
- AGENTS.md: Zod on inputs, RLS on every table, no role has DELETE, member numbers (never names or emails) in logs, no coloured edge bars, no new packages beyond `qrcode` and `@types/qrcode`.
- Commits: no Claude co-author line. UI changes: screenshots to Nash before committing. Hosted DB changes and pushes wait for Nash's yes.
- Files keep their own line endings (working copies are CRLF).

## Review Focus

1. **Mobile written many ways.** "0412 345 678", "+61 412 345 678", "61412345678", "(04) 1234 5678" all store as `+61412345678`. A landline or overseas number is refused with "Enter an Australian mobile number." Test in Task 3.
2. **The same friend sent twice**, by a double tap or by two members: one row (the first), and both people see the thank-you. Test in Tasks 1 and 3.
3. **Email case and spaces.** " Sam@Example.COM " equals "sam@example.com" for the duplicate and self checks. Test in Task 1.
4. **The sync retries a step.** A repeated `confirmed` (new requestId) answers `already` and the ledger still holds exactly +200. A reused requestId gets the first answer. Test in Tasks 2 and 4.
5. **The 60-day edge.** `joined` with `joinedOn` on the expiry date counts; the day after is refused as `expired`. Test in Task 2.

---

### Task 1: Tables, member code, friend submit (database)

**Files:**
- Create: `supabase/migrations/20261217020000_bring_a_friend_v2.sql`
- Create: `src/lib/referrals/invites-db.test.ts`
- Delete: `src/lib/referrals/referrals-db.test.ts`, but first move its comeback-bonus `describe` into `src/lib/referrals/comeback-db.test.ts`; those tests must keep passing.

**Interfaces:**
- Produces (SQL):
  - `settings`: drop `referral_points`; add `referral_join_points int not null default 200 check (between 0 and 1000)` and `referral_card_on boolean not null default false`.
  - `referral_codes (member_id uuid pk → members on delete cascade, code text unique check (code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$'), created_at)`.
  - `referral_invites (id uuid pk, member_id → members on delete cascade, first_name, last_name, email text null, mobile text null, consent_at, created_at, expires_at = created_at + 60 days, state text check in ('new','not_new','lead_created','joined','confirmed','cancelled','closed') default 'new', state_at, joined_member_number text null, joined_on date null, confirmed_at, payout_given_at, payout_given_by)`.
    - Partial unique indexes on `email` and on `mobile` where `state in ('new','not_new','lead_created')`.
    - Unique partial index on `joined_member_number` where it is not null.
  - RLS on, `revoke all from public, anon, authenticated` on both tables, `grant select … to service_role`.
  - Drop v1: `refer_friend`, `my_referrals`, `admin_referrals`, `admin_referral_step`, `settle_referral`, table `referrals`. The live table has 0 rows; recheck read-only before the live push (Task 7).
  - `my_referral_code() returns jsonb` (authenticated): `{result:'off'}` when the card is off, `{result:'not_linked'}`, otherwise `{result:'ok', code}`. Creates the code on first call (insert … on conflict do nothing, retry on a code collision). Derive the random characters from `gen_random_uuid()`; PGlite may not have pgcrypto.
  - `my_referral_invites() returns jsonb` (authenticated): the member's last 50, newest first, as `[{id, firstName, invitedOn, status, payOn, points}]`.
    - `status`: `invited` for new, not_new and lead_created; `joined` for joined (`payOn` = joined_on + 14); `paid` for confirmed (`points`); `closed` for cancelled and closed.
  - `referral_invite_target(p_code text) returns jsonb` (service_role): `{firstName}` of the referrer, or `null` when the card is off or the code is unknown.
  - `submit_referral_invite(p_code, p_first, p_last, p_email, p_mobile) returns jsonb` (service_role): `{result:'stored'|'duplicate'|'self'|'unknown'|'off'|'invalid'}`.
    - It re-checks the name rule, lower-cases the email and requires the mobile to match `^\+614\d{8}$`.
    - `self`: the email equals the referrer's `members.email`. The row is stored with state `not_new`; the result is still `self`, for the test.

- [ ] **Step 1: Write the failing tests** in `invites-db.test.ts`. Reuse the `as`, `member`, `one` and `rows` helpers from the v1 test.
  - `"no code and no invite while the card is off"`: `my_referral_code()` gives `{result:'off'}`; `submit_referral_invite` gives `off`; `referral_invite_target` gives `null`; `select count(*) from referral_invites` is 0.
  - `"a member gets one code that stays the same"`: with the card on, two calls give the same `code` matching `/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/`; a second member gets a different code.
  - `"a friend's invite is stored against the referrer"`: `submit(code,'Alex','Ng',' Alex@Example.COM ','+61412345678')` gives `stored`. The row has `email = 'alex@example.com'`, `state = 'new'` and `expires_at - created_at = '60 days'`. The member's list shows `[{firstName:'Alex', status:'invited', payOn:null, points:null}]`.
  - `"the first invite for an email or mobile stands"`: the same email from a second member gives `duplicate`; the same mobile with another email gives `duplicate`; there is one row.
  - `"a member can't invite themselves"`: the referrer's own email gives `self`, and the row's state is `not_new`.
  - `"bad input is refused"`: `'4lex'`, a name of 41 characters, `'0412345678'` (not normalised) and `'not-an-email'` each give `invalid`.
  - `"members never see other members' invites or codes"`: as `authenticated`, `select * from referral_invites` and `select * from referral_codes` raise permission denied.
  - `"anon can't call any of it"`: `submit_referral_invite` and `referral_invite_target` raise permission denied as `anon` and as `authenticated`.
- [ ] **Step 2: Run** `npx vitest run src/lib/referrals/invites-db.test.ts`. Expected: FAIL, because the functions don't exist.
- [ ] **Step 3: Write the migration's tables and these functions.** Use `security definer set search_path = ''` and the grants above. Add `'referral_invite_step'` to `admin_requests_action_check`, keeping `'referral_step'`.
- [ ] **Step 4: Run** `npx vitest run src/lib/referrals`. Expected: PASS, including the moved comeback tests.
- [ ] **Step 5: Run** `npm run security:expected-grants`, then `npx vitest run src/lib/security src/lib/supabase`. Expected: PASS. Update the `scripts/check-rls.mjs` table list: drop `referrals`, add `referral_codes` and `referral_invites`. Hand-edit `src/lib/database.types.ts` to match: the new tables, the settings columns and every new function's Args and Returns. `npm run db:types` reads the live database, which won't have this migration yet.

### Task 2: Sync steps, payout, staff steps, expiry (database)

**Files:**
- Modify: `supabase/migrations/20261217020000_bring_a_friend_v2.sql`
- Modify: `src/lib/referrals/invites-db.test.ts`

**Interfaces:**
- Consumes: the Task 1 tables.
- Produces (all service_role):
  - `admin_referral_invites(p_state text, p_limit int) returns jsonb`, with `p_state` in `new | lead_created | joined`, newest first, at most 200 rows. Each row is `{id, referrerNumber, firstName, lastName, email, mobile, createdAt, expiresAt, state, joinedMemberNumber, joinedOn}`. Email and mobile are null once erased.
  - `admin_referral_invite_step(p_id uuid, p_step text, p_member_number text, p_joined_on date, p_actor text) returns jsonb`, giving `{result:'done'|'already'|'not_found'|'invalid'|'wrong_state'|'taken'|'expired'|'too_soon'}`. Moves:
    - `new → not_new | lead_created`.
    - `lead_created → joined`. Needs a number and a date; the date must not be after `expires_at`'s local date (else `expired`); the number must not be the referrer's own (`invalid`) and must not already be taken (`taken`). Erases email and mobile.
    - `joined → confirmed`. Refused as `too_soon` before `joined_on + 14`. Inserts a ledger row `(member, referral_join_points, 'Friend joined Asset', 'referral', id::text)` and sets `confirmed_at`.
    - `joined → cancelled`.
    - Repeating the current state gives `already`. Any other move gives `wrong_state`.
  - `admin_referral_rewards(p_state text, p_limit int) returns jsonb`, with `p_state` in `due | all`. Each row is `{id, memberNumber, friendFirstName, state, createdAt, joinedOn, confirmedAt, payoutGivenAt, payoutGivenBy}`. `due` means confirmed and the payout not yet given.
  - `admin_referral_reward_step(p_id uuid, p_step text, p_staff text) returns jsonb`, with `p_step` in `payout_given | undo_payout`, giving `{result:'done'|'already'|'not_found'|'invalid'|'not_confirmed'}`.
  - `close_expired_referral_invites() returns int`. Invites in `new | not_new | lead_created` past `expires_at` become `closed`, with email and mobile set to null. Returns how many it closed.

- [ ] **Step 1: Write the failing tests.**
  - `"a new friend becomes a lead, joins, and pays +200 after 14 days"`: lead_created, then joined (`'ANON-NEW1'`, today − 15), then confirmed gives `done`. The ledger sum for `'referral'` is 200. `ledger_points(today, today, true, false, member)` includes 200. The member's list shows `status:'paid', points:200`. The pull row has `email` and `mobile` null.
  - `"no pay before 14 days"`: joined today, then confirmed gives `too_soon`; the ledger is 0; the list shows `status:'joined'` with `payOn` = today + 14.
  - `"a friend who wasn't new never pays and still looks invited"`: not_new gives `done`; then joined gives `wrong_state`; the list shows `status:'invited'`.
  - `"a cancelled friend closes with no points"`: cancelled gives `done`, the ledger is 0 and the status is `closed`.
  - `"a repeated confirm pays once"` (Review Focus 4): two `confirmed` calls give `done` then `already`, and the ledger is exactly 200.
  - `"one referrer per new member"`: a second invite joined with the same number gives `taken`.
  - `"the 60-day edge"` (Review Focus 5): with `created_at` set back 60 days, a `joinedOn` equal to the expiry's local date gives `done`; on another invite, the day after gives `expired`.
  - `"expired invites close and lose their contact details"`: an invite created 61 days ago gives `close_expired_referral_invites() = 1`; its state is `closed`, email and mobile are null, and the member sees `closed`.
  - `"staff mark the reward given, and can undo it"`: a confirmed invite is in `due`; payout_given gives `done` and drops it from `due`; undo_payout gives `done` and it is back. Payout_given on an unconfirmed invite gives `not_confirmed`.
  - `"none of the staff or sync functions run as authenticated or anon"`.
- [ ] **Step 2: Run** `npx vitest run src/lib/referrals/invites-db.test.ts`. Expected: FAIL.
- [ ] **Step 3: Write the functions in the migration.**
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Sabotage.** Change the 14-day check to 13 and confirm "no pay before 14 days" fails. Drop the email/mobile erase on joined and confirm the first test fails. Restore both, then print the baseline: all pass.
- [ ] **Step 6: Commit** the migration and the DB tests locally. Don't push.

### Task 3: The friend's page and form

**Files:**
- Create: `src/lib/referrals/invite-input.ts` (Zod schema plus `normaliseAuMobile`), with `invite-input.test.ts` next to it.
- Create: `src/app/r/[code]/page.tsx` and `src/components/referral-invite-form.tsx` (client), with tests in `src/app/r/[code]/page.test.tsx`.
- Create: `src/app/api/referral-invite/route.ts`, with tests in `src/app/api/referral-invite/route.test.ts`.
- Modify: `src/lib/admin/store.ts` to add `referralTarget(code): Promise<{ firstName: string } | null>` and `submitReferralInvite(input): Promise<string>`.

**Interfaces:**
- Produces:
  - `normaliseAuMobile(raw: string): string | null`.
  - `referralInviteSchema`: Zod over `{ code, firstName, lastName, email, mobile, consent: literal(true), website: max(0) }`. `website` is the honeypot; its output has `mobile` normalised.
  - `POST /api/referral-invite` with a JSON body:
    - `200 {ok:true}` for every stored, duplicate, self, unknown or off outcome, and for a filled honeypot.
    - `400 {error, field}` for invalid input; `429` when rate limited; `403` when not same-origin; `503` when unavailable.

- [ ] **Step 1: Write the failing tests.**
  - `normaliseAuMobile`: "0412 345 678", "+61 412 345 678", "61412345678" and "(04) 1234 5678" all give "+61412345678"; "03 9123 4567", "+44 7700 900123" and "0412" give null (Review Focus 1).
  - Route: a valid body gives 200 and `submitReferralInvite` is called with the lower-cased email and the normalised mobile.
    - When the store answers `duplicate`, `self`, `unknown` or `off`, the reply is still `200 {ok:true}` (Review Focus 2).
    - A filled `website` gives 200 and the store is not called.
    - A missing `consent` gives 400 with `field:"consent"`.
    - A cross-origin request gives 403.
    - Rate limits: `takeRateLimit("referral-invite-address", ip, 20, 3600)` and `takeRateLimit("referral-invite-code", code, 30, 86400)`. Either one `limited` gives 429; `unavailable` gives 503.
    - No log line contains the email or the mobile.
  - Page:
    - A known code renders "Sam invited you to train at Asset Health & Performance.", the four fields, the consent tick "Asset can contact me about joining." and a link to `/privacy`.
    - An unknown code, or the card being off, renders "This invite link isn't valid".
    - After a successful submit the form is replaced by "Thanks, Alex. Someone from Asset will be in touch about joining."
- [ ] **Step 2: Run** `npx vitest run src/lib/referrals/invite-input.test.ts src/app/r src/app/api/referral-invite`. Expected: FAIL.
- [ ] **Step 3: Implement.** The route mirrors `src/app/api/auth/email/route.ts`: same-origin check, Zod, both rate limits before any write, then the store with the admin client. The page is a server component that calls `referralTarget` and renders the client form. Add `noindex` metadata. `/r` is not a member tab, so it stays out of `src/proxy.ts`'s `sessionPath`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** locally.

### Task 4: Sync and staff routes

**Files:**
- Create: `src/app/api/admin/referral-invites/route.ts` (GET) and `src/app/api/admin/referral-invites/step/route.ts` (POST).
- Modify: `src/app/api/admin/referrals/route.ts` and `src/app/api/admin/referrals/step/route.ts` to the reward states.
- Modify: `src/lib/admin/http.ts` (schemas), `src/lib/admin/store.ts`, and `src/lib/admin/write.ts` (add the `"referral_invite_step"` Action).
- Rewrite: `src/app/api/admin/referrals-routes.test.ts`, and create `src/app/api/admin/referral-invites-routes.test.ts`.

**Interfaces:**
- Consumes: the Task 2 functions.
- Produces:
  - `adminReferralInviteListSchema`: `{ state: enum(['new','lead_created','joined']).default('new'), limit ≤ 200, default 100 }`.
  - `adminReferralInviteStepSchema`: `{ id, step: enum(['not_new','lead_created','joined','confirmed','cancelled']), memberNumber?, joinedOn?, actor, requestId }`, strict. `memberNumber` and `joinedOn` are required exactly when the step is `joined`, and `joinedOn` must be a real date.
  - `adminReferralListSchema` becomes `{ state: enum(['due','all']).default('due'), limit }`.
  - `adminReferralStepSchema` becomes `{ id, step: enum(['payout_given','undo_payout']), actor, requestId }`.
  - HTTP mapping for both step routes: `done` and `already` give 200 `{ok:true, state}`; `not_found` gives 404; `invalid` gives 400; `taken`, `wrong_state`, `expired`, `too_soon` and `not_confirmed` give 409 `{error}`; anything else is thrown (503, requestId freed).
  - Audit: `referral_invite.<step>` and `referral.<step>`, with `{inviteId}` only.
- [ ] **Step 1: Write the failing tests.**
  - Each route refuses without the admin key (401).
  - GET passes state and limit through and returns `{rows}`.
  - `joined` without `joinedOn` gives 400.
  - A reused requestId with the same body returns the first answer, and the store is called once (Review Focus 4).
  - Each result maps to the status above.
  - The staff list's default state is `due`.
- [ ] **Step 2: Run** `npx vitest run src/app/api/admin/referral`. Expected: FAIL.
- [ ] **Step 3: Implement** with `guardAdmin`, `adminWrite` and `invalidField`, the same way as the current referral routes.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** locally.

### Task 5: Member cards (Rewards and Missions), QR, removing v1

**Files:**
- Run: `npm install qrcode` and `npm install -D @types/qrcode`.
- Create: `src/lib/member/referral-invites.server.ts`, providing `getBringAFriend(): Promise<BringAFriend>`.
- Create: `src/components/bring-a-friend.tsx` (with a small client share button), `src/components/bring-a-friend.test.tsx`, and `src/lib/referrals/qr.ts`, providing `inviteQrSvg(url: string): Promise<string>`.
- Modify: `src/app/(app)/rewards/page.tsx`, `src/app/(app)/missions/page.tsx`, `src/lib/member/prizes.server.ts` and `src/components/prizes-view.tsx`.
  - The how-to-earn line reads "+200 when a friend you invite joins." It shows only when the card is on, with `referralJoinPoints`.
- Delete: `src/components/refer-friend.tsx` and its test, `src/lib/member/referrals.server.ts`, the `refer` member action in `src/lib/survivor/actions.ts`, the `referred` and `referral_limit` outcomes and the `action-notice.tsx` entry, and their tests. Update `signed-out.test.tsx`'s mock and `rewards-dashboard.test.tsx`.
- Modify: `src/lib/admin/export.ts`. Swap `referrals` for `referral_codes` and `referral_invites`, and update the `settings` column list.

**Interfaces:**
- Produces: `type BringAFriend = { kind: 'off' } | { kind: 'unavailable' } | { kind: 'ok'; code: string; url: string; qrSvg: string; points: number; invites: Invite[] }`, where `Invite = { id, firstName, invitedOn, status: 'invited'|'joined'|'paid'|'closed', payOn: string|null, points: number|null }`.
- [ ] **Step 1: Write the failing tests.**
  - `inviteQrSvg("https://x.test/r/ABCDEFGH")`: render it to pixels with `sharp`, decode with `jsqr`, and get the same URL back.
  - Card:
    - The heading is "Bring a friend".
    - It shows "Bring a friend who's new to Asset. When they join, you get +200 points."
    - The QR has alt text "QR code for your invite link", and there is a "Share link" button.
    - Status lines: Invited; "Joined · +200 on 31 Dec"; "Joined · +200"; Closed.
    - No text matches `/free|\$|reward|Evan|wasn't new|already a member/i`.
  - `kind:'off'` renders nothing on Rewards and on Missions.
  - The Missions card links to `/rewards#bring-a-friend`.
- [ ] **Step 2: Run** `npx vitest run src/components/bring-a-friend.test.tsx src/lib/referrals src/components src/app/(app)`. Expected: FAIL.
- [ ] **Step 3: Implement.**
  - The share button uses `navigator.share` and falls back to copying the link.
  - The QR SVG is built on the server and inlined.
  - No coloured edge bars.
  - Remove v1 and fix every import that breaks.
- [ ] **Step 4: Run** `npx tsc --noEmit && npx eslint src && npx vitest run --maxWorkers=3`. Expected: all pass.
- [ ] **Step 5: Screenshots** at 390 px wide, with the card switched on in the fixture: Rewards card, Missions card, the friend page (form and thank-you), and the invalid link page. Check for horizontal overflow and dead clicks. Show them to Nash and wait for his OK before committing this task.

### Task 6: Expiry job, privacy, data rule

**Files:**
- Modify: `src/app/api/cron/photo-purge/route.ts`, the daily clean-up. Call `close_expired_referral_invites()` through a new `adminStore().closeExpiredReferralInvites()`. Log the count only.
- Modify: its test.
- Modify: `src/app/privacy/page.tsx` and `src/app/legal-pages.test.tsx`.
- Modify: AGENTS.md's data rule (line 22).

- [ ] **Step 1: Write the failing tests.**
  - The clean-up calls the expiry and still purges photos if the expiry throws (each step isolated).
  - Privacy text:
    - "a friend's first and last name, email and mobile";
    - "so the gym can contact them about joining, with their OK";
    - "the member who invited them sees their first name only";
    - "erased after 60 days if they don't join";
    - "The gym keeps the enquiry in its contact system."
  - The old "We don't contact your friend and we don't ask for their details" is gone.
- [ ] **Step 2: Implement.** In AGENTS.md add: "Exception (Nash, 17 Dec: \"Yes, 60 days max\"): a referred friend's name, email and mobile, kept at most 60 days."
- [ ] **Step 3: Run** `npx vitest run src/app`. Expected: PASS.
- [ ] **Step 4: Commit** locally.

### Task 7: Hand-over (verify, brief Jimmy, wait for Nash)

- [ ] **Step 1:** Full suite, tsc and lint. Print the counts.
- [ ] **Step 2:** `npx supabase db push --remote --dry-run`. Expected: it lists only `20261217020000_bring_a_friend_v2.sql`. Read-only check: `select count(*) from public.referrals` is 0.
- [ ] **Step 3:** Write `docs/referral-invites-contract.md` for the sync and the dashboard. Cover:
  - the two sync endpoints, the step moves, the result codes and the HTTP statuses;
  - the staff reward list and the given/undo steps;
  - that `actor` is required, e.g. `{staffId: <sync uuid>, name: "AHP sync"}`, and `requestId` per attempt;
  - that the card stays off until Nash switches `referral_card_on`.

  Send it to Jimmy.
- [ ] **Step 4:** Ask Nash, in one message, to approve: the database change live, the push, and that the card stays off until the sync and dashboard are ready. Then log it with the librarian.
