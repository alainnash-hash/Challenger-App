-- Bring a friend: friends waiting for a call from the desk, until the sync makes them GHL leads (Nash, 18 Dec: "can
-- you track those for now?"). Read-only. Run:
--   npx supabase db query --remote --read-only -f scripts/referral-friends-to-call.sql
-- Newest first. A friend drops off this list once the sync moves the invite on (lead_created, not_new) or the invite
-- closes after 60 days. Friends' details go to Nash for the desk; never into a log, commit or the library.
select to_char(i.created_at at time zone 'Australia/Melbourne', 'Dy DD Mon HH24:MI') as left_details,
       i.first_name, i.last_name, i.mobile, i.email,
       m.clubfit_member_id as invited_by_number, m.first_name as invited_by
from public.referral_invites i
left join public.members m on m.id = i.member_id
where i.state = 'new'
order by i.created_at desc;
