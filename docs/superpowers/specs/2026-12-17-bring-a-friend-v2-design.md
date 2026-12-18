# Bring a friend v2: the friend scans, the join pays — design

Status: approved by Nash, 17 Dec 2026 ("start building"). Replaces the 15 Dec "Bring a friend" flow (live in `e3bd5ce`; 0 rows used).

## Why

Nash, 17 Dec: "whats the easiest for the memberes. his friends scans their code on their phone. then we detect that. but that member gets the points once his friends signs up. then we dont need to have this manual since we will know new joins."

Today a member types a friend's name and staff tick "came in" (+100) and "joined" by hand. Nobody has used it, and Steve's desk buttons for it never shipped (`ahp-pulse-web` `steve/referrals-desk` `c3d9e41`, on hold). v2 removes every manual step except handing over the gym's own reward.

## Goals

- A member shows or sends their own code; a friend scans it on their phone and leaves their details.
- The gym gets the friend as a lead in GHL, tagged with who referred them, so staff can follow up.
- When the friend joins in ClubFit (desk or online), the member gets **+200** automatically, on the board.
- Staff see "reward due" on the dashboard and tap **Given** once the gym's reward is handed over.

## Non-goals

- No points for a visit or trial (Nash: "Drop it"). The +100 "came in" step goes.
- The app never says what the gym's reward is (Nash, 15 Dec: "dont say what they win just ask evan").
- No automatic email or SMS to the friend or the member. Staff follow up by hand.

## Anti-goals (a failure even if it works)

- Paying for someone who is already, or was ever, a member.
- Telling a member anything about their friend's membership history.
- Anyone being able to list, guess or spam other members' codes or friends' details.
- Any message sent to a member or friend from code under test (Jimmy's hard rule).

## Decisions (Nash, 17 Dec, option picks)

| Question | Nash picked |
|---|---|
| Where the scan goes | "Short form, gym follows up" |
| Points on joining | "+200" |
| Visit points | "Drop it" |
| Gym's reward | "Dashboard list" |
| New member test | "why not dont we have a list of all people who signed up from the past?" — match against that list |
| GHL automations on a new contact or tag | "No automations fire" |
| Which joins pay | "Full memberships only" (ongoing memberships and family plans; not trials or class packs) |
| Friend cancels in cooling-off | "Pay after 14 days" |
| Keeping a friend's details | "Yes, 60 days max" |
| QR library | "Yes, add it" (`qrcode`, MIT) |
| Bring the Fam (+150) | "this will be different point system from the bring the fam so this will be like a challenge from the start or like new challenge something we can post this in the community too" — separate; both can pay |
| Community | "an announcement? like new mission earn big points" — a launch announcement, no post per join |

## How it works

### 1. The member's code (app)

- Shown as a standing mission from launch to the end of the season: a **Bring a friend** card on the Missions tab ("Bring a friend who's new to Asset · +200 when they join") that opens the full card on the Rewards tab.
- Rewards tab, "Bring a friend" card: the member's QR code, a **Share link** button (Web Share API, copy fallback) and a list of friends who scanned it.
- Each member gets one random code (8 characters, unambiguous alphabet), created the first time the card loads. The link is `https://assetchallengerapp.vercel.app/r/<code>`.
- Friend list statuses, never naming membership history: **Invited** → **Joined · +200 on <date>** (the date 14 days after they joined) → **Joined · +200**; after 60 days without joining, **Closed**. A friend who turns out not to be new stays **Invited** until it closes at 60 days (see Calls I made).
- Card text: "Bring a friend who's new to Asset. When they join, you get +200 points." Nothing about the gym's reward. (Copy to be finalised with screenshots.)

### 2. The friend's page (app, public)

- `/r/<code>`: "<First name> invited you to train at Asset Health & Performance." Asks first name, last name, email, mobile, and a required tick: "Asset can contact me about joining." Link to the Privacy Policy.
- Submitting shows the same thank-you page whatever happens (new, already a member, already invited by someone else, bad code), so the page reveals nothing.
- Protected like the sign-in form: Zod validation (names use the same letters-only rule as today's `refer_friend`), per-address and per-code rate limits, a honeypot field. An unknown code shows a plain "This invite link isn't valid" page (this tells a guesser which codes exist; acceptable at 8 random characters with rate limits).
- Stored: referrer, friend's names, email (lower-cased), mobile (normalised to +61…), consent time, created time, expires 60 days later.
- Rules applied in the app at submit:
  - The friend's email equals the referrer's own: stored as `not_new` (no lead, no points). The app holds no member mobiles, so a matching mobile is caught by the sync in step 2.
  - The same email or mobile already has an open invite from anyone: the first one stands; the second is not stored.

### 3. The sync: lead and "is this person new?" (ahp-sync)

Build from ahp-sync origin/main (it has `src/rewards`, `REWARDS_ADMIN_KEY` and the recovery-logs pull this mirrors).

Sync prerequisite: `cf_members` gets a `first_seen_at` column, set on insert and never updated (`synced_at` is overwritten every run, so it can't say when a member first appeared). Existing rows get the time the column is added.

On each run (nightly, and 9am / 1pm / 5pm):

1. Pull new invites from the app: `GET /api/admin/referral-invites?state=new` (admin key).
2. For each, compare email and normalised mobile (both sides normalised to +61…; `cf_members.mobile` is ClubFit's raw format) with every `cf_members` row of **any** status (Active, PaymentIssue, Suspended, Archived), **including** staff and test records, whose `first_seen_at` is **before the invite was created**.
   - Match: report `not_new` to the app. No lead, no points.
   - Someone known only as a past trial prospect (`cf_prospects`) and never a member still counts as new.
   - No match: upsert the GHL contact (no tags in the upsert body, which replaces all tags), then add tags `bring-a-friend` and `referred-by-<member number>` with the tags call. Report `lead_created`.
3. Only full memberships count: plan kinds `membership` and `family` from `src/rewards/membership.js`; `trial`, `class_pack` and `staff` don't. A trialist who moves to a full membership before the invite expires does count.
4. For every invite still `lead_created`: if a `cf_members` row with `first_seen_at` after the invite was created matches its email or mobile on a full membership, and its plan start (or sale date) is before the invite's expiry, report `joined` with the member number and plan start.
5. For every invite `joined` whose plan start is 14+ days ago: if that member is still on a full membership (not cancelled), report `confirmed`; if they cancelled within the 14 days, report `cancelled`. This also covers a friend who joins at the desk before the next sync run: step 2 sees them as first seen after the invite, so not `not_new`, and step 3 pays.

Reports go to `POST /api/admin/referral-invites/step` with `{ id, step: "not_new" | "lead_created" | "joined" | "confirmed" | "cancelled", memberNumber?, joinedOn?, requestId }`, retry-safe like the current referral steps.

Why pull plus step, not the Rewards outbox: it reuses the admin-route pattern the app already has for referrals and avoids a new outbox event type, where an unknown type makes the app reject the whole batch.

### 4. The app pays (app)

- On `joined`, the app marks the invite joined (no points yet). On `confirmed`, it adds one ledger row: source `referral`, +200 (`settings.referral_join_points`, default 200), public, counted in the week it's confirmed, and marks **reward due**. On `cancelled`, the invite closes with no points.
- Separate from Bring the Fam: a friend who also completes the week 5 challenge for the member earns that +150 as well.
- Once per friend: a second `joined` for the same invite, or for the same member number on another invite, is a no-op (a unique partial index on the joined member number; the earliest invite wins).
- `not_new` and `lead_created` change only the invite's state.
- Expiry: invites not joined 60 days after creation become `closed`. Email and mobile are erased then, and also as soon as an invite is `joined` (first name kept for the member's list). The app's nightly backup copy catches up on its next run. The GHL lead is not erased by the app; the privacy page says the gym keeps the enquiry in its contact system.

### 5. Staff (ahp-pulse-web)

- Steve's branch is adapted (Jimmy briefs him once this design is approved): the list shows **reward due** (member number, friend's name, joined date) with one **Given** button, plus Undo. The came-in step and its button go.
- Reads the existing `GET /api/admin/referrals` and `POST /api/admin/referrals/step` (`payout_given`, `undo`), changed to the new states.

## Changes to what's live

- `referrals` (0 rows) is replaced by the invite model above. The `refer_friend` member action, its card and the `came_in`/`joined` staff steps go. Also touched: `known-sources.ts`, `expected-grants.json`, `export.ts` (new tables), the `admin_requests` action check, `database.types.ts`, `scripts/check-rls.mjs`, and the contract Steve built against. The Welcome back +30 is untouched.
- Member codes are created on first view of the card, insert-on-conflict-do-nothing keyed by member, and only while the card is switched on.
- Privacy page: friends' details (name, email, mobile), why (so the gym can contact them about joining, with their OK), who sees them (staff, the referring member sees the first name only), and erasure after 60 days if they don't join.
- Rewards "how to earn" line: "+200 when a friend you invite joins."
- AGENTS.md data rule: add that the app keeps a referred friend's name, email and mobile for at most 60 days (Nash, 17 Dec: "Yes, 60 days max").

## Launch announcement

When the card is switched on, the gym posts in the Community feed as a coach post: a new mission, bring a friend who's new to Asset and earn +200 when they join. There's no automatic post each time a friend joins.

## Rollout order

1. App first: invite tables, `/r/<code>`, the card, both admin endpoints, payouts, privacy. Ship with the QR card hidden until the sync is ready.
2. Sync: add `first_seen_at`; then a dry run (report what it would tag and match, no GHL writes), an independent check of that report, then switch on.
3. Dashboard: Steve's adapted list and Given button.
4. Turn on the card. Test with a staff-made friend end to end. Announce.

## Changes, 18 Dec (Nash's answers, and the whole-branch review)

These replace what the sections above say about trials, the 14-day wait, and when the gym's reward is due.

- **What counts:** a paid trial or a membership. Free trials don't (Nash: "session and 200 for both. as long as the friend pays for the trial"). The sync decides "paid".
- **When:** the day the friend starts, the member gets +200 and the gym's free session is due on the dashboard (Nash: "As soon as friend Y starts", "Same day as the session"). No 14-day wait; the `confirmed` and `cancelled` sync steps are gone.
- **Refunds:** if the friend cancels and is refunded, staff tap "take back" on the dashboard: the +200 comes off (a `referral_undo` ledger row, counted the day it's taken back) and the friend shows as Closed.
- **The gym's reward is a free session**, separate from a Gold member's own free sessions (Nash: "we should make sure it doesnt mix in with member x free gold sessions"; "maybe just tag that and separate from gold tracker"). The sync and the Gold tracker tag referral sessions and leave them out of the Gold count. That's ahp-sync and the dashboard, not this app.
- **Review fixes:** invites close the day after their 60th day (gym's timezone), so a join on the last day still counts; a join dated before the scan is refused; the sync's pull is oldest first with paging; the migration stops if `referrals` has rows; a member with no first name gets "A friend invited you"; a member who isn't active gets no working link; last name is erased with email and mobile; the card stays hidden unless the switch reads on; common phone and name forms (+61 (0)4…, 0061…, O'Brien typed on an iPhone) are accepted.

## Calls I made (Nash to check)

- **New to Asset** = the friend's email or mobile is not on the gym's member list in any status. Gaps: an ex-member who comes back with a new email and phone, or someone the gym had before the sync started (Jimmy: the list "only covers people ClubFit still had when the sync started"). A family sharing an email or phone with a member counts as not new.
- Gold's free weekly session is unrelated (Nash, 18 Dec: "for gold members they have free session it doesnt conflict with that"). A friend who only came in on a Gold member's guest pass has no member row of their own (at most a prospect), so they still count as new (Jimmy's read-only check, 18 Dec).
- **60 days** to join from the scan. **First scan wins.** Members can't invite themselves.
- A friend who isn't new is never shown as such to the member; it stays "Invited" and closes at 60 days.
- Friend's email and mobile are erased at 60 days if they don't join.
- The friend page asks for both email and mobile (both are used to match).

## Known limits

- Consent is the friend's tick on their own phone, but a member could fill the form in with a friend's details. The gym's follow-up call is where consent is confirmed.
- A friend lead becomes a GHL contact, so the friend can sign in to the app (sign-in only checks for a GHL contact) and will see "link your membership" until they join.

## Open for Nash

1. Approve this design, including the calls above.

## What's left to the builder

Table and column names, the code alphabet, the friend page's layout and copy within the rules above, the exact rate limits, and test structure.
