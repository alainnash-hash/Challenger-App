-- Scan the QR and you're in (Nash, 10 Dec: "i want it to be automatic they scan and get in"; "just switch to default
-- show and they can hide").
-- From now on the Join page links a first sign-in to its membership and joins it in one go, and joining puts the
-- member on the board unless they untick "Show me on the gym board & TV". Until today a first sign-in from the QR
-- wasn't linked yet when the join ran, so the join was refused and nothing tried again; and joining left everyone
-- hidden. This puts right, once, the members already signed in:
-- 1. A linked, current member (never staff) who signed in but isn't in the running season joins it.
-- 2. Everyone in the running season goes on the board. They can hide in Community. Staff and non-competitors still
--    never show anywhere (member_competes).
-- Members who never signed in to the app are left as they are, so nobody appears on the TV without using the app.
insert into public.season_members (season_id, member_id)
select s.id, m.id
from public.members m, (select (public.running_season(public.gym_today())).id) s
where s.id is not null
  and m.auth_user_id is not null and m.status = 'active' and m.clubfit_member_id is not null
  and coalesce(m.entitlements->>'member_class', '') <> 'staff'
  and public.member_current(m.id)
on conflict do nothing;

update public.members m
set show_on_leaderboard = true
where not m.show_on_leaderboard
  and exists (select 1 from public.season_members sm
              where sm.member_id = m.id and sm.season_id = (public.running_season(public.gym_today())).id);
