-- Shared rate limiting for write endpoints (first use: sign-in email requests).
--
-- Counters live in the database so a limit holds across every server instance.
-- Keys are "<scope>:<keyed hash>"; no address or email is stored in the clear.
-- The table has RLS on, no policies and no grants: it is reachable only through
-- take_rate_limit(), which only the server role may call.

create table public.rate_limits (
  key text not null check (char_length(key) between 1 and 200),
  window_start timestamptz not null,
  count int not null default 1 check (count > 0),
  primary key (key, window_start)
);
create index rate_limits_window_idx on public.rate_limits (window_start);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated, service_role;

-- Counts one attempt in the current fixed window and reports whether it is
-- still within the limit. Old windows are removed as a side effect.
create or replace function public.take_rate_limit(p_key text, p_limit int, p_window_seconds int)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  v_window timestamptz;
  v_count int;
begin
  if p_key is null or p_limit is null or p_window_seconds is null
     or p_limit < 1 or p_window_seconds not between 1 and 86400 then
    raise exception 'invalid rate limit arguments';
  end if;
  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  delete from public.rate_limits where window_start < now() - interval '2 days';

  insert into public.rate_limits as r (key, window_start)
  values (p_key, v_window)
  on conflict (key, window_start) do update set count = r.count + 1
  returning r.count into v_count;

  return v_count <= p_limit;
end
$$;

revoke all on function public.take_rate_limit(text, int, int) from public, anon, authenticated;
grant execute on function public.take_rate_limit(text, int, int) to service_role;
