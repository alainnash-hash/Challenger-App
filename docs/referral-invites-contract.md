# Bring a friend v2: contract for the sync and the staff dashboard

For: Jimmy (ahp-sync) and the ahp-pulse-web session (Steve's desk list). App side built on branch
`bring-a-friend-v2`; design: `docs/superpowers/specs/2026-12-17-bring-a-friend-v2-design.md` (Nash, 17 Dec), with
its "Changes, 18 Dec" section.

**The card is off.** Nothing happens until Nash switches `settings.referral_card_on` to true. While it's off, no
member codes are made, the cards don't show, `/r/<code>` says the link isn't valid and the friend form stores
nothing. So the sync can be built and deployed before launch: the pull just returns no rows.

## What happens (Nash, 18 Dec)

1. Member X shows their QR code (Rewards tab). Friend Y scans it, lands on `/r/<code>` and leaves first name, last
   name, email, Australian mobile and their OK to be contacted. The app stores an invite against member X.
2. The sync pulls new invites, decides whether friend Y is new to Asset, and makes a GHL lead if so.
3. When friend Y starts a **paid trial or a membership** ("session and 200 for both. as long as the friend pays for
   the trial"), the sync reports `joined`. That day member X gets +200 points (`settings.referral_join_points`) and
   the gym's **free session** is due ("As soon as friend Y starts", "Same day as the session"). No 14-day wait.
4. Staff see "free session due" on the dashboard and tick Given once it's booked or handed over. If friend Y cancels
   and is refunded, staff tap Take back: the +200 comes off and the invite closes.

## Keeping the referral session apart from Gold sessions (ahp-sync, dashboard)

Nash, 18 Dec: "we should make sure it doesnt mix in with member x free gold sessions"; "maybe just tag that and
separate from gold tracker". A Gold member who refers a friend gets the referral session on top of their Gold
sessions. The session must be tagged as a referral session wherever it's booked or paid, and the Gold tracker
(Gold Session Ledger, paid-week rule, Gold Pay) must leave it out of the member's Gold allowance and show it on its
own line for the contractor's pay. How it's tagged in Nookal is the sync's and dashboard's call; this app only
records that it's due and when staff gave it.

## Auth and retries (all four routes)

- `Authorization: Bearer <REWARDS_ADMIN_KEY>`, server to server. A request with an `Origin` or `Cookie` header is
  refused (403 `server_only`). 120 requests a minute per address (429 `rate_limited`).
- Every POST carries `actor` and `requestId`:
  - `actor`: `{ "staffId": "<uuid>", "name": "<1-80 chars>" }`, e.g. `{ "staffId": "<the sync's uuid>", "name": "AHP sync" }`.
    For the dashboard, the signed-in staff member.
  - `requestId`: a new UUID per attempt. A retry of the same attempt reuses it and gets the first answer back.
    The same `requestId` with a different body gives 409 `request_id_conflict`; one still running gives 409
    `in_progress`.
- 400 `invalid` for a bad body, 503 `unavailable` for an outage (safe to retry with the same `requestId`).

## Sync: pull invites

`GET /api/admin/referral-invites?state=new|lead_created&limit=1..200&after=<invite id>` (default `new`, 100)

```json
{ "rows": [ { "id": "uuid", "referrerNumber": "ASSE1234", "firstName": "Alex", "lastName": "Ng",
              "email": "alex@example.com", "mobile": "+61412345678",
              "createdAt": "2026-12-20T01:02:03Z", "expiresAt": "2027-02-18T01:02:03Z",
              "state": "new", "joinedMemberNumber": null, "joinedOn": null } ] }
```

- **Oldest first, paged.** Keep calling with `after` set to the last row's `id` until a page has fewer rows than
  `limit`. Every open invite is reachable however many there are.
- Email is lower-cased; mobile is always `+614XXXXXXXX`.
- `referrerNumber` is null if the member has since unlinked from the app.
- `new`: check against the member list and make the lead. `lead_created`: watch for a paid trial or membership.

## Sync: report a step

`POST /api/admin/referral-invites/step`

```json
{ "id": "uuid", "step": "joined", "memberNumber": "ASSE3999", "joinedOn": "2026-12-28",
  "actor": { "staffId": "uuid", "name": "AHP sync" }, "requestId": "uuid" }
```

| step | from | meaning |
|---|---|---|
| `not_new` | `new` | friend Y's email or mobile is on a `cf_members` row first seen before the invite. No lead, no points. |
| `lead_created` | `new` | friend Y is new and is now a GHL lead. |
| `joined` | `lead_created` | friend Y started a paid trial or a membership. Needs `memberNumber` and `joinedOn` (the day it started). Member X gets +200 that day and the free session is due. The app erases last name, email and mobile. |

`memberNumber` and `joinedOn` are required for `joined` and refused on every other step.

**Report a join before the invite closes.** `joinedOn` must fall between the day the friend scanned (gym's
timezone) and the invite's last day (`expiresAt`'s date). The app closes invites the day after that last day, and a
closed invite can't be joined.

| answer | HTTP | what to do |
|---|---|---|
| `{ok:true, state:"done"}` | 200 | done |
| `{ok:true, state:"already"}` | 200 | the invite is already at that step: treat as done |
| `not_found` | 404 | no such invite: drop it |
| `invalid` | 400 | bad body; `memberNumber` is the referrer's own; or `joinedOn` is before the scan |
| `wrong_state` | 409 | the invite isn't at the `from` state (closed, not new, or `joined` again with a different number) |
| `taken` | 409 | that member number is already joined on another invite: the earliest invite keeps it |
| `expired` | 409 | `joinedOn` is after the invite's last day |

Audited in the app as `referral_invite.<step>` with the invite id only.

### Deciding "new" and "paid"

- Compare email and normalised mobile with every `cf_members` row of any status (Active, PaymentIssue, Suspended,
  Archived), staff and test records included, whose `first_seen_at` is before the invite's `createdAt`. A match is
  `not_new`.
- Someone known only as a prospect (`cf_prospects`) and never a member still counts as new. A friend let in on a Gold
  member's guest pass has no `cf_members` row of their own, so they still count as new (Jimmy's check, 18 Dec).
- `joined` = a paid trial or a membership. A free trial doesn't count; staff plans don't count. A free trialist who
  moves to a paid plan before the invite's last day does count, on the day the paid plan starts.
- GHL: upsert the contact with no tags in the body (an upsert replaces all tags), then add `bring-a-friend` and
  `referred-by-<member number>` with the tags call. No automations fire on these tags (Nash, 17 Dec).

## Staff dashboard: free session list

`GET /api/admin/referrals?state=due|all&limit=1..200` (default `due`, 100)

```json
{ "rows": [ { "id": "uuid", "memberNumber": "ASSE1234", "friendFirstName": "Alex", "state": "joined",
              "createdAt": "...", "joinedOn": "2026-12-28", "points": 200,
              "payoutGivenAt": null, "payoutGivenBy": null } ] }
```

- `due`: friend Y signed up, member X has their +200, and the free session hasn't been given. `all`: every friend
  who signed up (`state: "joined"`) and those whose points were taken back (`state: "cancelled"`). Latest sign-up
  first. Member numbers and the friend's first name only. `memberNumber` is null if the member unlinked.

`POST /api/admin/referrals/step` with `{ id, step, actor, requestId }`

| step | meaning |
|---|---|
| `payout_given` | the free session was booked or handed over |
| `undo_payout` | a mistake: back on the due list |
| `take_back` | friend Y cancelled and was refunded: member X's +200 comes off, the invite closes and leaves the due list |

- 200 `{ok:true, state:"done"|"already"}`, 404 `not_found`, 400 `invalid`, 409 `not_joined` (friend Y hasn't signed
  up, or the points were already taken back). Audited as `referral.<step>` with the invite id only.
- The old `came_in` and `joined` desk steps are gone. Steve's branch needs Given, Undo and Take back.

## Data rules

- Never log a friend's name, email or mobile; member numbers only.
- The app keeps a friend's last name, email and mobile at most 60 days (Nash, 17 Dec: "Yes, 60 days max"), and
  erases them as soon as the friend signs up. The first name stays for member X's list. The GHL contact is the gym's
  enquiry record and stays in GHL.
- No SMS or email to the friend from the sync or the app.
