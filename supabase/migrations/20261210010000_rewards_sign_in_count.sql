-- The staff overview needs a count only. An Auth row can exist as soon as an
-- email code is requested, before the member has completed sign-in.
create or replace function public.rewards_signed_in_count()
returns bigint
language sql stable security definer set search_path = ''
as $$
  select count(*)
  from auth.users
  where email_confirmed_at is not null and last_sign_in_at is not null;
$$;

revoke all on function public.rewards_signed_in_count() from public, anon, authenticated;
grant execute on function public.rewards_signed_in_count() to service_role;
