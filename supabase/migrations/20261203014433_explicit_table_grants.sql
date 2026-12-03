-- Explicit, least-privilege table grants.
--
-- The initial migration created RLS policies but relied on Supabase's default
-- table grants, which this project does not have: `authenticated` could read
-- nothing and `service_role` only settings(id, timezone). A local `supabase start`
-- has the opposite problem and grants everything. Start from nothing so both
-- environments end up identical, then grant only what is needed.
--
-- RLS still applies to `authenticated`: a grant makes a table reachable, the
-- policy decides which rows. `service_role` bypasses RLS and is server-only.

revoke all on all tables in schema public from anon, authenticated, service_role;

-- Future tables start closed until a migration grants access explicitly.
alter default privileges in schema public
  revoke all on tables from anon, authenticated, service_role;

-- Signed-in members: read through the existing policies (own rows; settings for all).
grant select on public.settings to authenticated;
grant select on public.members to authenticated;
grant select on public.checkins to authenticated;
grant select on public.points_ledger to authenticated;
grant select on public.weekly_streaks to authenticated;
-- Restated from the initial migration: the table-level revoke above removes it.
grant update (nickname, show_on_leaderboard, photo_consent) on public.members to authenticated;
-- membership_rules and admin_audit: no member access on purpose (server only).

-- Server (webhook, cron, admin endpoints). No DELETE or TRUNCATE anywhere.
grant select on public.settings to service_role;
grant select, insert, update on public.members to service_role;
grant select, insert on public.checkins to service_role;
-- Append-only ledger: rows can be added and read, never changed or removed.
grant select, insert on public.points_ledger to service_role;
grant select, insert, update on public.weekly_streaks to service_role;
grant select, insert, update on public.membership_rules to service_role;
grant select, insert on public.admin_audit to service_role;
