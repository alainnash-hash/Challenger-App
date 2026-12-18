# Bring a friend v2: contract for the sync and the staff dashboard

For: Jimmy (ahp-sync) and the ahp-pulse-web session (Steve's desk list). App side built on branch
`bring-a-friend-v2`; design: `docs/superpowers/specs/2026-12-17-bring-a-friend-v2-design.md` (Nash, 17 Dec).

**The card is off.** Nothing happens until Nash switches `settings.referral_card_on` to true. While it's off, no
member codes are made, the cards don't show, `/r/<code>` says the link isn't valid and the friend form stores
nothing. So the sync can be built and deployed before launch: the pull just returns no rows.

## What happens

1. A member shows their QR code (Rewards tab). A friend scans it, lands on `/r/<code>` and leaves first name, last
   name, email, Australian mobile and their OK to be contacted. The app stores an invite against the member.
2. The sync pulls new invites, decides whether the friend is new to Asset, and makes a GHL lead if so.
3. The sync watches for the friend joining on a full membership, then confirms 14 days later. On `confirmed` the
   app gives the member +200 (`settings.referral_join_points`).
4. Staff see "reward due" on the dashboard and tick Given once the gym's own reward is handed over.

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

`GET /api/admin/referral-invites?state=new|lead_created|joined&limit=1..200` (default `new`, 100)

```json
{ "rows": [ { "id": "uuid", "referrerNumber": "ASSE1234", "firstName": "Alex", "lastName": "Ng",
              "email": "alex@example.com", "mobile": "+61412345678",
              "createdAt": "2026-12-20T01:02:03Z", "expiresAt": "2027-02-18T01:02:03Z",
              "state": "new", "joinedMemberNumber": null, "joinedOn": null } ] }
```

- Newest first. Email is lower-cased; mobile is always `+614XXXXXXXX`. Both are `null` once erased (on `joined`,
  and when an invite closes after 60 days).
- `new`: check against the member list and make the lead. `lead_created`: watch for a join. `joined`: confirm 14
  days later.

## Sync: report a step

`POST /api/admin/referral-invites/step`

```json
{ "id": "uuid", "step": "joined", "memberNumber": "ASSE3999", "joinedOn": "2026-12-28",
  "actor": { "staffId": "uuid", "name": "AHP sync" }, "requestId": "uuid" }
```

| step | from | meaning |
|---|---|---|
| `not_new` | `new` | the friend's email or mobile is on a `cf_members` row first seen before the invite. No lead, no points. |
| `lead_created` | `new` | the friend is new and is now a GHL lead. |
| `joined` | `lead_created` | needs `memberNumber` and `joinedOn` (the day their full membership started, no later than the invite's last day). The app erases email and mobile. |
| `confirmed` | `joined` | 14 or more days after `joinedOn` and still on a full membership. The member gets +200. |
| `cancelled` | `joined` | they left within the 14 days. No points. |

`memberNumber` and `joinedOn` are required for `joined` and refused on every other step.

| answer | HTTP | what to do |
|---|---|---|
| `{ok:true, state:"done"}` | 200 | done |
| `{ok:true, state:"already"}` | 200 | the invite is already at that step: treat as done |
| `not_found` | 404 | no such invite: drop it |
| `invalid` | 400 | bad body, or `memberNumber` is the referrer's own |
| `wrong_state` | 409 | the invite isn't at the `from` state (or `joined` again with a different number) |
| `taken` | 409 | that member number is already joined on another invite: the earliest invite keeps it |
| `expired` | 409 | `joinedOn` is after the invite's last day |
| `too_soon` | 409 | `confirmed` before `joinedOn + 14` (the gym's timezone): try again on a later run |

Audited in the app as `referral_invite.<step>` with the invite id only.

### Deciding "new" (from the design, plus one call)

- Compare email and normalised mobile with every `cf_members` row of any status (Active, PaymentIssue, Suspended,
  Archived), staff and test records included, whose `first_seen_at` is before the invite's `createdAt`. A match is
  `not_new`.
- Someone known only as a trial prospect (`cf_prospects`) and never a member still counts as new.
- **Gold guest passes (Nash, 18 Dec: "for gold members they have free session it doesnt conflict with that"):** a
  friend who has only visited as a guest on a Gold member's guest pass, and was never on a paid plan, still counts
  as new. Jimmy: please check how ClubFit records a guest-pass visitor. If it's a `cf_members` row, treat a row that
  has only ever been a guest like a prospect, not a member.
- Only full memberships count for `joined` and `confirmed`: plan kinds `membership` and `family` from
  `src/rewards/membership.js`. Trials, class packs and staff plans don't. A trialist who moves to a full membership
  before the invite expires does count.
- GHL: upsert the contact with no tags in the body (an upsert replaces all tags), then add `bring-a-friend` and
  `referred-by-<member number>` with the tags call. No automations fire on these tags (Nash, 17 Dec).

## Staff dashboard: reward list

`GET /api/admin/referrals?state=due|all&limit=1..200` (default `due`, 100)

```json
{ "rows": [ { "id": "uuid", "memberNumber": "ASSE1234", "friendFirstName": "Alex", "state": "confirmed",
              "createdAt": "...", "joinedOn": "2026-12-28", "confirmedAt": "...",
              "payoutGivenAt": null, "payoutGivenBy": null } ] }
```

- `due`: the friend joined and stayed 14 days, the member has their +200, and the gym's reward hasn't been handed
  over. `all`: every friend who joined. Newest first. Member numbers and the friend's first name only.

`POST /api/admin/referrals/step` with `{ id, step: "payout_given" | "undo_payout", actor, requestId }`

- 200 `{ok:true, state:"done"|"already"}`, 404 `not_found`, 400 `invalid`, 409 `not_confirmed` (the friend hasn't
  been confirmed yet). Audited as `referral.<step>` with the invite id only.
- The old `came_in` and `joined` desk steps are gone. Steve's branch needs only the Given and Undo buttons.

## Data rules

- Never log a friend's name, email or mobile; member numbers only.
- The app keeps a friend's email and mobile at most 60 days (Nash, 17 Dec: "Yes, 60 days max"). The GHL contact is
  the gym's enquiry record and stays in GHL.
- No SMS or email to the friend from the sync or the app.
