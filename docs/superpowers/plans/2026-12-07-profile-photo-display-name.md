# Profile photo + display name: implementation plan

> For agentic workers: implement task by task, tests first. Steps use checkbox (`- [ ]`) syntax.

**Goal:** members set a profile photo and a display name; both show wherever members see each other.

**Architecture:** the photo reuses the Community photo pipeline (sharp re-encode in memory, private bucket, served
through an app route that asks the database first). The display name is the existing `members.nickname`, now changed
only through one checked database function; the direct column grant is revoked in the same migration.

**Tech stack:** Next.js 16 route handlers, Supabase (Postgres functions, private Storage bucket), sharp, Zod 4,
Vitest + PGlite, Playwright.

**Spec:** Jimmy's brief relayed from Nash, 7 Dec (parts 3 and 4), with Nash's picks: photo re-encoded on the server
(the Community pipeline), one file per member, member can remove it, staff remove through an audited admin route, no
photo in logs; display name free text, 24 max, trimmed and spaces collapsed, bad words and empty or symbol-only names
blocked, staff reset, audit trail (old, new, when, who), used everywhere a name shows. Nash, 7 Dec: "do the photo and
name first then do the other 1-3".

## Global constraints

- Display name: 2 to 24 characters after trimming and collapsing spaces; at least one letter or digit; not on the
  blocked-word list. The rule lives in SQL (`public.display_name_problem`), so no path skips it.
- `revoke update (nickname) on public.members from authenticated` ships in the same migration as the new function.
- Staff reset: there is no last-name column, so a reset sets the nickname to null and the member shows as their first
  name (the brief said first name + last initial; flagged to Nash and Jimmy).
- Existing nicknames that fail the new rule are counted (read-only) and reported; no bulk change without Nash.
- Photo: square 512 px JPEG, metadata stripped (sharp, never `withMetadata`), private bucket `community-photos`, path
  `profiles/<photo id>.jpg` built in SQL (no member number or name in it). A new photo replaces the old one; the old
  file is queued for deletion by trigger. No photo bytes or file names in logs.
- Zod on every route input; RLS on every new table, no member policy; admin routes use `adminWrite` (REWARDS_ADMIN_KEY,
  requestId, audit row). No new packages.

## Review focus

1. A member who removes their photo: feed, board and You fall back to the initial at once (next request 404s).
2. Names with emoji, accents or two spaces in a row ("Zoë  K") are kept and tidied, not refused.
3. Someone writing the nickname column directly with the old grant: refused (permission denied).
4. Unlinked or signed-out visitors can't fetch any profile photo.
5. A HEIC upload from an iPhone gets the existing "unsupported_type / heic" answer (the browser downscale converts first).

---

### Task 1: migration `20261208070000_profile_photo_display_name.sql`

**Files:** create the migration; test `src/lib/profile/profile-db.test.ts` (PGlite, pattern of `security-db.test.ts`);
update `src/lib/security/expected-grants.json` via `npm run security:expected-grants`.

**Produces (SQL):**
- `display_name_problem(p_name text) returns text`: null when fine, else `too_short | too_long | no_letters | blocked`.
  Plus `tidy_display_name(p_name text) returns text` (trim, collapse whitespace).
- `display_name_changes(id, member_id, old_name, new_name, changed_at, changed_by)`: RLS on, no member grant.
- `set_display_name(p_name text) returns jsonb` (authenticated, own row only): `{result: saved, name} | {result:
  invalid, reason} | {result: not_linked}`; writes an audit row; empty string clears (back to first name).
- `admin_reset_display_name(p_member_number text, p_staff text) returns jsonb` (service_role): `reset | not_found`.
- `profile_photos(member_id pk, photo_id unique, path, bytes, updated_at)`; trigger queues the old path into
  `storage_purge_queue` on update of path and on delete.
- `set_profile_photo(p_photo_id uuid, p_bytes int)` (authenticated): upsert, path built here; `saved | not_linked`.
- `remove_profile_photo()` (authenticated) and `admin_remove_profile_photo(p_member_number, p_staff)` (service_role).
- `profile_photo_access(p_photo uuid)` (authenticated): the path when the caller is a linked member, else no row.
- `community_feed` and `leaderboard_week` / `leaderboard_season` redefined from their latest versions with one more
  field per person: `photo` (photo id or null).
- `admin_requests` action check gains `display_name_reset`, `profile_photo_remove`.

- [ ] Write `profile-db.test.ts`: the rules table for `display_name_problem` ("Zoë  K" ok, "  " no_letters, "!!" no_letters, 25 chars too_long, "a" too_short, a blocked word in any case or with spaces/leet blocked); authenticated can't `update members set nickname`; `set_display_name` saves tidy, audits old/new/who, refuses blocked; feed and board return `photo`; replacing a photo queues the old path; access refused for an unlinked caller.
- [ ] Run: `npx vitest run src/lib/profile/profile-db.test.ts`, expect FAIL (functions missing).
- [ ] Write the migration; run the test, expect PASS; run `npm run security:expected-grants` and the grants test.
- [ ] Dry run against the hosted database's shape: `begin; <migration>; rollback;` through the read-only pooler, and count existing nicknames that fail the rule (report, change nothing).

### Task 2: server routes

**Files:** `src/lib/profile/photo.ts` (upload/remove/serve, built on `src/lib/photos/*`), `src/lib/photos/process.ts`
(add `processAvatar(input): Promise<{ data: Buffer; bytes: number }>` sharing the sniff and limits; 512x512 cover,
quality 82), `src/app/api/profile/photo/route.ts` (POST multipart `photo`; DELETE), `src/app/api/profile/photo/[id]/route.ts`
(GET), `src/app/api/profile/name/route.ts` (POST `{name}`), `src/app/api/admin/member/display-name/route.ts` and
`src/app/api/admin/member/photo/route.ts` (POST `{memberNumber, actor, requestId}`). Tests beside each.

Shapes (for Jimmy):
- `POST /api/profile/name {name}` → 200 `{result:"saved", name}` | 400 `{error:"invalid", reason}` | 401 | 403 not_linked | 429 | 503.
- `POST /api/profile/photo` multipart `photo` → 200 `{result:"saved", src}` | 400 unsupported_type/corrupt/animated/too_many_pixels | 413 | 401 | 403 | 429 | 503.
- `DELETE /api/profile/photo` → 200 `{result:"removed"}`.  `GET /api/profile/photo/<id>` → JPEG or 404.
- `POST /api/admin/member/display-name {memberNumber, actor, requestId}` → 200 `{ok:true, state:"reset"}` | 404 not_found; audit `member.display_name_reset`.
- `POST /api/admin/member/photo {memberNumber, actor, requestId}` → 200 `{ok:true, state:"removed"|"none"}` | 404 not_found; audit `member.photo_remove`.

- [ ] Tests first for each route (same origin, signed out, not linked, Zod refusals, DB answers mapped, files discarded on DB failure, no file name or bytes logged); run, expect FAIL; implement; run, expect PASS.

### Task 3: UI

**Files:** `src/components/you/profile-header.tsx` (avatar + name + "Edit profile" sheet: photo change/remove, name
field with the rule's message), `src/components/you/you-profile.tsx`, `src/components/avatar.tsx` (photo or initial,
shared by feed, board, podium and You), `community-feed.tsx`, `community-board.tsx`, domain types in
`src/lib/domain/community.ts` and the leaderboard mapper.

- [ ] Tests first: You shows the photo or the initial; the sheet saves a name and shows each refusal in words; remove photo returns to the initial; feed and board render an `img` with empty alt when `photo` is set.
- [ ] Phone screenshots at 390 wide, light and dark; dead-click list; Nash's OK before commit.

### Task 4: ship

- [ ] Full vitest, tsc, lint, e2e; sabotage (revoke removed, filter skipped, old path not queued, access open to unlinked) with the baseline printed first.
- [ ] Nash's OK on screenshots and the migration; apply the migration to the hosted project; push; verify live; log; route shapes and every name location to Jimmy.
