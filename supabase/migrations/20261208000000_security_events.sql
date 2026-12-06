-- Security Watch for the Rewards app, Part A (design: DESIGN-rewards-security-watch.md v2,
-- approved by Jimmy 4 Dec; Nash's rulings 4 Dec: "Country + scrambled code", 30 days,
-- member numbers only, no health or kind-of-session data in any signal). Revised after
-- Jimmy's review (4 Dec): flood caps, per-kind answers, views in the grants report.
--
-- security_events: a small record of sign-in attempts, refusals, limit hits and the
-- daily prize run, written by our own routes (Supabase's auth table is empty on this
-- project, so the two sign-in routes are the only sign-in source). No raw address,
-- email or code is ever stored: the server sends a keyed hash (its own key, not the
-- Supabase secret key) and a two-letter country. Rows older than 30 days are removed,
-- at most 500 per insert, as a side effect of inserting (like rate_limits).
--
-- Flooding: most of these events can be caused by anyone on the internet, so a source
-- that repeats itself is capped. Over the cap the row is not stored; only a count per
-- kind and hour is kept (security_event_drops), so "a flood happened" is never lost.
--
-- RLS on, no policies, every right revoked from every role (as rate_limits). Written
-- only through record_security_event() and read only through security_signals(), both
-- server-role only. security_grants_report() lists names and privileges from the
-- catalogue for the weekly drift check, never row data. No existing function that pays
-- points is changed.

create table public.security_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null check (kind in (
    'email_requested', 'email_limited', 'code_wrong', 'code_ok', 'code_limited',
    'claim_refused', 'member_limited',
    'admin_401', 'admin_server_only', 'admin_not_configured', 'admin_429', 'security_not_configured',
    'cron_401', 'cron_not_configured', 'cron_run',
    'webhook_bad_signature', 'webhook_429')),
  -- A member number, or "u:"/"e:" plus a short keyed hash; never an email or a name.
  subject text check (subject is null or subject ~ '^([A-Za-z0-9-]{1,32}|[ue]:[0-9a-f]{12})$'),
  ip_hash text check (ip_hash is null or ip_hash ~ '^[0-9a-f]{12}$'),
  country text check (country is null or country ~ '^[A-Z]{2}$'),
  -- A small closed code (for example "recipient" or "not_linked"), never free text.
  detail text check (detail is null or detail ~ '^[a-z0-9_-]{1,32}$'),
  -- Counts only, for cron_run: weeks awarded, members paid (every winner row written,
  -- including a 0-point rank), season prizes.
  counts int[] constraint security_events_counts_check check (counts is null or (kind = 'cron_run' and cardinality(counts) = 3
                                          and array_position(counts, null) is null and 0 <= all (counts)))
);
create index security_events_at_idx on public.security_events (at);
create index security_events_kind_source_idx on public.security_events (kind, ip_hash, at);
create index security_events_kind_at_idx on public.security_events (kind, at);
alter table public.security_events enable row level security;
revoke all on public.security_events from public, anon, authenticated, service_role;

-- Rows not stored because a cap was reached: a count per kind and hour.
create table public.security_event_drops (
  kind text not null check (kind ~ '^[a-z0-9_]{1,32}$'),
  hour timestamptz not null,
  count int not null default 1 check (count > 0),
  primary key (kind, hour)
);
alter table public.security_event_drops enable row level security;
revoke all on public.security_event_drops from public, anon, authenticated, service_role;

-- One event. p_user, when given, turns the subject into the member number if that
-- account is linked (otherwise the "u:" hash the server sent is kept).
-- Caps (placeholders, tune after the dry run): the same kind from the same source more
-- than 10 times in a minute; and per kind per hour, 1,000 for the sign-in kinds and 300
-- for the admin, cron and webhook refusals. Member kinds (a signed-in member, already
-- rate limited per member) and the prize run are never capped by the hour.
create or replace function public.record_security_event(p_kind text, p_subject text, p_user uuid, p_ip_hash text,
                                                        p_country text, p_detail text, p_counts int[])
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_subject text := p_subject;
  v_hour_cap int := case
    when p_kind in ('email_requested', 'email_limited', 'code_wrong', 'code_ok', 'code_limited') then 1000
    when p_kind in ('claim_refused', 'member_limited', 'cron_run') then null
    else 300 end;
begin
  delete from public.security_events where id in (
    select e.id from public.security_events e where e.at < now() - interval '30 days' order by e.id limit 500);
  delete from public.security_event_drops where hour < now() - interval '30 days';

  if p_kind <> 'cron_run' and (
       (select count(*) from public.security_events e
        where e.kind = p_kind and e.ip_hash is not distinct from p_ip_hash and e.at > now() - interval '1 minute') >= 10
       or (v_hour_cap is not null and (select count(*) from public.security_events e
                                       where e.kind = p_kind and e.at > now() - interval '1 hour') >= v_hour_cap)) then
    insert into public.security_event_drops as d (kind, hour) values (p_kind, date_trunc('hour', now() at time zone 'UTC') at time zone 'UTC')
      on conflict (kind, hour) do update set count = d.count + 1;
    return;
  end if;

  if p_user is not null then
    v_subject := coalesce((select m.clubfit_member_id from public.members m
                           where m.auth_user_id = p_user and m.clubfit_member_id is not null), p_subject);
  end if;
  insert into public.security_events (kind, subject, ip_hash, country, detail, counts)
    values (p_kind, v_subject, p_ip_hash, p_country, p_detail, p_counts);
end $$;
revoke all on function public.record_security_event(text, text, uuid, text, text, text, int[]) from public, anon, authenticated;
grant execute on function public.record_security_event(text, text, uuid, text, text, text, int[]) to service_role;

-- A date from text, or null when it isn't one (a malformed ledger source_id must never
-- make the whole signals answer fail).
create or replace function public.security_try_date(p_text text) returns date
language plpgsql immutable set search_path = ''
as $$
begin
  if p_text !~ '^\d{4}-\d{2}-\d{2}$' then return null; end if;
  return p_text::date;
exception when others then
  return null;
end $$;
revoke all on function public.security_try_date(text) from public, anon, authenticated;
grant execute on function public.security_try_date(text) to service_role;

-- The hourly read for the dashboard's Security Watch (GET /api/admin/security/signals).
-- Named columns only: never points_ledger.reason, admin_audit.details, review_note,
-- an email, a name of a member, or any breakdown of a member's points by source
-- type (a source such as a clinic check-up must never be tied to a member).
-- p_known: the ledger source types the code knows (src/lib/security/known-sources.ts).
-- p_per_kind: at most this many events of each kind, the newest, so a flood of one
-- kind can never push another out of the answer; kindCounts has every kind's total.
create or replace function public.security_signals(p_since timestamptz, p_known text[], p_per_kind int)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_now timestamptz := now();
  v_tz text := (select s.timezone from public.settings s limit 1);
  v_today date := (now() at time zone (select s.timezone from public.settings s limit 1))::date;
begin
  if p_since is null or p_since < v_now - interval '48 hours' or p_since > v_now
     or p_per_kind is null or p_per_kind not between 1 and 125 or p_known is null then
    raise exception 'invalid security_signals arguments';
  end if;

  return jsonb_build_object(
    'generatedAt', v_now, 'since', p_since, 'until', v_now,
    'truncated', exists (select 1 from public.security_events e where e.at >= p_since and e.kind <> 'cron_run'
                         group by e.kind having count(*) > p_per_kind),

    'events', (select coalesce(jsonb_agg(jsonb_build_object('at', e.at, 'kind', e.kind, 'subject', e.subject, 'ipHash', e.ip_hash,
                                                            'country', e.country, 'detail', e.detail) order by e.at, e.id), '[]'::jsonb)
      from (select x.id, x.at, x.kind, x.subject, x.ip_hash, x.country, x.detail,
                   row_number() over (partition by x.kind order by x.at desc, x.id desc) as n
            from public.security_events x where x.at >= p_since and x.kind <> 'cron_run') e
      where e.n <= p_per_kind),

    -- Every kind seen in the window: rows stored, and rows not stored because a cap was
    -- reached (counted by the hour, so the first hour may include a little before since).
    'kindCounts', (select coalesce(jsonb_agg(jsonb_build_object('kind', k.kind, 'stored', k.stored, 'dropped', k.dropped) order by k.kind), '[]'::jsonb)
      from (select coalesce(s.kind, d.kind) as kind, coalesce(s.n, 0) as stored, coalesce(d.n, 0) as dropped
            from (select e.kind, count(*)::int as n from public.security_events e where e.at >= p_since and e.kind <> 'cron_run' group by e.kind) s
            full join (select d.kind, sum(d.count)::int as n from public.security_event_drops d
                       where d.hour >= date_trunc('hour', p_since at time zone 'UTC') at time zone 'UTC' group by d.kind) d on d.kind = s.kind) k),

    -- Events in the window with no address hash: all of them when the hash key is missing.
    'nullHashRows', (select count(*)::int from public.security_events e where e.at >= p_since and e.kind <> 'cron_run' and e.ip_hash is null),

    -- Points gained per member (all sources together), only members over a floor
    -- (half the dashboard's thresholds, so it has room to judge).
    'pointJumps', (select coalesce(jsonb_agg(jsonb_build_object('memberNumber', m.clubfit_member_id, 'points60m', j.p60,
                                                                'points24h', j.p24, 'rows24h', j.n24) order by j.p24 desc, m.clubfit_member_id), '[]'::jsonb)
      from (select l.member_id,
                   coalesce(sum(l.amount) filter (where l.created_at >= v_now - interval '60 minutes'), 0)::int as p60,
                   sum(l.amount)::int as p24, count(*)::int as n24
            from public.points_ledger l
            where l.created_at >= v_now - interval '24 hours' and l.amount > 0
            group by l.member_id) j
      join public.members m on m.id = j.member_id
      where j.p60 >= 300 or j.p24 >= 500),

    -- Claims (story share, recipe share, mission, away workout) in the window:
    -- the most in any 5 minutes, and refused claims in the last hour.
    'claimBursts', (with c as (
        select s.member_id, s.created_at from public.share_claims s where s.created_at >= p_since
        union all select r.member_id, r.created_at from public.recipe_shares r where r.created_at >= p_since
        union all select mc.member_id, mc.created_at from public.mission_completions mc where mc.created_at >= p_since
        union all select a.member_id, a.created_at from public.away_workouts a where a.created_at >= p_since
      ), peak as (
        select c1.member_id, max((select count(*) from c c2 where c2.member_id = c1.member_id
                                  and c2.created_at between c1.created_at and c1.created_at + interval '5 minutes'))::int as n
        from c c1 group by c1.member_id
      )
      select coalesce(jsonb_agg(jsonb_build_object('memberNumber', m.clubfit_member_id, 'claims5m', peak.n,
               'refused60m', (select count(*)::int from public.security_events e
                              where e.kind = 'claim_refused' and e.subject = m.clubfit_member_id and e.at >= v_now - interval '60 minutes'))
             order by peak.n desc, m.clubfit_member_id), '[]'::jsonb)
      from peak join public.members m on m.id = peak.member_id
      where peak.n >= 3),

    -- Staff take-backs of story and recipe shares (admin_audit 'share.reverse').
    -- Counts and the staff display name only; never details or notes.
    'takeBacks', (with t as (
        select (a.created_at at time zone v_tz)::date as day, a.staff_name, a.created_at,
               case a.target_type
                 when 'share_claim' then (select s.member_id from public.share_claims s where s.id::text = a.target_id)
                 when 'recipe_share' then (select r.member_id from public.recipe_shares r where r.id::text = a.target_id)
               end as member_id
        from public.admin_audit a
        where a.action = 'share.reverse' and a.created_at >= v_now - interval '16 days'
      )
      select jsonb_build_object(
        'today', (select count(*)::int from t where t.day = v_today),
        'avg14d', (select round(count(*)::numeric / 14, 2) from t where t.day between v_today - 14 and v_today - 1),
        'byStaffToday', (select coalesce(jsonb_agg(jsonb_build_object('staffName', x.staff_name, 'count', x.n) order by x.n desc, x.staff_name), '[]'::jsonb)
                         from (select t.staff_name, count(*)::int as n from t where t.day = v_today group by t.staff_name) x),
        'repeatMembers', (select coalesce(jsonb_agg(jsonb_build_object('memberNumber', m.clubfit_member_id, 'count7d', x.n) order by x.n desc, m.clubfit_member_id), '[]'::jsonb)
                          from (select t.member_id, count(*)::int as n from t
                                where t.member_id is not null and t.created_at >= v_now - interval '7 days'
                                group by t.member_id having count(*) >= 2) x
                          join public.members m on m.id = x.member_id))),

    -- Ledger rows in the last 24 hours from a source the code doesn't know (totals per
    -- unknown source only, never per member), and week_bonus rows of the last 7 days
    -- whose source_id isn't '<member uuid>:<date>' (the prize check can't read them).
    'ledgerSources', jsonb_build_object(
      'unknown', (select coalesce(jsonb_agg(jsonb_build_object('sourceType', x.source_type, 'rows24h', x.n) order by x.source_type), '[]'::jsonb)
        from (select l.source_type, count(*)::int as n from public.points_ledger l
              where l.created_at >= v_now - interval '24 hours' and not (l.source_type = any (p_known))
              group by l.source_type) x),
      'badSourceIds', (select count(*)::int from public.points_ledger l
        where l.source_type = 'week_bonus' and l.created_at >= v_now - interval '7 days'
          and (l.source_id !~ '^[0-9a-f-]{36}:' or public.security_try_date(split_part(l.source_id, ':', 2)) is null))),

    -- The last 3 prize runs. pointsPaid: week_bonus rows written in the 15 minutes
    -- up to the run's record (one run is far shorter than that).
    'cronRuns', (select coalesce(jsonb_agg(jsonb_build_object('at', r.at, 'result', r.detail, 'weeks', r.counts[1], 'membersPaid', r.counts[2],
                   'pointsPaid', (select coalesce(sum(l.amount), 0)::int from public.points_ledger l
                                  where l.source_type = 'week_bonus' and l.created_at between r.at - interval '15 minutes' and r.at),
                   'seasonPrizes', r.counts[3]) order by r.at desc), '[]'::jsonb)
      from (select e.at, e.detail, e.counts from public.security_events e where e.kind = 'cron_run' order by e.at desc limit 3) r),

    -- Prize accuracy over the last 7 days: every week awarded, or paid, in that time.
    -- It compares the LEDGER with week_winners (what the award run wrote down: each
    -- winner's rank bonus at award time, ties each with their own row). It does not
    -- re-rank the week, so a wrong winner chosen by award_week_bonus would not show here.
    'prizeCheck', (with paid as (
        select l.member_id, public.security_try_date(split_part(l.source_id, ':', 2)) as week_start, l.amount, l.created_at
        from public.points_ledger l where l.source_type = 'week_bonus'
      ), weeks as (
        select w.week_start from public.week_awards w where w.awarded_at >= v_now - interval '7 days'
        union select p.week_start from paid p where p.created_at >= v_now - interval '7 days' and p.week_start is not null
      ), checked as (
        select wk.week_start,
          (select coalesce(sum(p.amount), 0)::int from paid p where p.week_start = wk.week_start) as paid,
          (select coalesce(sum(w.points), 0)::int from public.week_winners w where w.week_start = wk.week_start) as expected,
          array_remove(array[
            case when (select count(*) from public.week_awards a where a.week_start = wk.week_start) > 1 then 'awarded_twice' end,
            case when not exists (select 1 from public.week_awards a where a.week_start = wk.week_start)
                  and exists (select 1 from paid p where p.week_start = wk.week_start) then 'no_award' end,
            case when exists (select 1 from paid p join public.seasons s on p.week_start >= coalesce(s.opens_on, s.starts_on)
                                and p.week_start < s.starts_on where p.week_start = wk.week_start) then 'preseason' end,
            case when exists (select 1 from paid p where p.week_start = wk.week_start
                                and not exists (select 1 from public.week_winners w where w.week_start = p.week_start and w.member_id = p.member_id)) then 'not_a_winner' end,
            case when exists (select 1 from paid p join public.week_winners w on w.week_start = p.week_start and w.member_id = p.member_id
                              where p.week_start = wk.week_start and w.points <> p.amount) then 'amount' end,
            case when exists (select 1 from paid p join public.week_awards a on a.week_start = p.week_start
                              where p.week_start = wk.week_start and p.created_at > a.awarded_at + interval '1 hour') then 'paid_after_award' end
          ], null) as issues
        from weeks wk
      )
      select coalesce(jsonb_agg(jsonb_build_object('weekStart', c.week_start, 'paid', c.paid, 'expected', c.expected,
                                                   'ok', c.paid = c.expected and cardinality(c.issues) = 0, 'issues', to_jsonb(c.issues))
                                order by c.week_start), '[]'::jsonb)
      from checked c),

    'couldNot', jsonb_build_array(jsonb_build_object('check', 'supabase_direct_sign_in', 'why', 'not_built'))
  );
end $$;
revoke all on function public.security_signals(timestamptz, text[], int) from public, anon, authenticated;
grant execute on function public.security_signals(timestamptz, text[], int) to service_role;

-- The weekly drift check: what the catalogue says, names and privileges only.
-- Tables, views, materialized views and foreign tables in public (not those an extension
-- owns), with whether a view runs with the caller's rights (security_invoker); what anon
-- and authenticated can do with each (PUBLIC grants included, as Postgres counts them),
-- column-only grants, every policy, and every function with its security definer flag
-- and its settings (search_path), so a definer/invoker flip or a dropped search_path shows.
create or replace function public.security_grants_report()
returns jsonb language sql stable security definer set search_path = ''
as $$
  with t as (
    select c.oid, c.relname, c.relkind, c.relrowsecurity, c.reloptions from pg_catalog.pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and not exists (select 1 from pg_catalog.pg_depend d where d.objid = c.oid and d.deptype = 'e')
  ), f as (
    select p.oid, p.oid::regprocedure::text as signature, p.prosecdef, p.proconfig from pg_catalog.pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')
      and not exists (select 1 from pg_catalog.pg_depend d where d.objid = p.oid and d.deptype = 'e')
  ), roles(role) as (values ('anon'), ('authenticated')),
  privs(priv) as (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE'))
  select jsonb_build_object(
    'tables', (select coalesce(jsonb_agg(jsonb_build_object(
        'name', t.relname,
        'kind', case t.relkind when 'v' then 'view' when 'm' then 'matview' when 'f' then 'foreign' else 'table' end,
        'rls', t.relrowsecurity,
        'securityInvoker', case when t.relkind = 'v'
          then coalesce(t.reloptions && array['security_invoker=true', 'security_invoker=on', 'security_invoker=1'], false) end
      ) order by t.relname), '[]'::jsonb) from t),
    'grants', (select coalesce(jsonb_agg(g.line order by g.line), '[]'::jsonb) from (
        select t.relname || '|' || r.role || '|' || lower(pv.priv) as line
        from t cross join roles r cross join privs pv where pg_catalog.has_table_privilege(r.role, t.oid, pv.priv)
        union
        select t.relname || '.' || a.attname || '|' || r.role || '|' || lower(pv.priv)
        from t join pg_catalog.pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
        cross join roles r cross join (values ('SELECT'), ('INSERT'), ('UPDATE')) pv(priv)
        where pg_catalog.has_column_privilege(r.role, t.oid, a.attnum, pv.priv)
          and not pg_catalog.has_table_privilege(r.role, t.oid, pv.priv)
        union
        select f.signature || '|' || r.role || '|execute'
        from f cross join roles r where pg_catalog.has_function_privilege(r.role, f.oid, 'EXECUTE')) g),
    'functions', (select coalesce(jsonb_agg(f.signature || '|' || case when f.prosecdef then 'definer' else 'invoker' end
                                            || '|' || coalesce(array_to_string(f.proconfig, ','), '') order by f.signature), '[]'::jsonb) from f),
    'policies', (select coalesce(jsonb_agg(p.line order by p.line), '[]'::jsonb) from (
        select pol.tablename || '|' || pol.policyname || '|' || lower(pol.cmd) || '|' || array_to_string(pol.roles, ',') as line
        from pg_catalog.pg_policies pol where pol.schemaname = 'public') p)
  )
$$;
revoke all on function public.security_grants_report() from public, anon, authenticated;
grant execute on function public.security_grants_report() to service_role;
