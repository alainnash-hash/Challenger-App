-- FUEL THE ASSET recipe shares (Nash, 4 Dec: "let us know you made the recipe by
-- sharing online and tagging us"). A recipe card on Home links to a recipe page
-- (recipes themselves are static in app code); a member who made it and shared it
-- online taps "I shared it" and gets points ONCE PER RECIPE on the honour system,
-- like a story share (default 10 points, Jimmy's default, Nash can change it).
-- Staff see these on the same review list as story shares and can take the points
-- back. Shapes agreed with Jimmy, 4 Dec.

-- 1. The recipes that can earn points. A slug that is not here, or not active, can
-- never earn anything. Members read only the active ones, and only these columns.
create table public.recipes (
  slug text primary key check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 64),
  title text not null check (char_length(title) between 1 and 120),
  episode int not null check (episode > 0),
  points int not null default 10 check (points between 0 and 100),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.recipes enable row level security;
revoke all on public.recipes from public, anon, authenticated;
create policy "members read active recipes" on public.recipes for select to authenticated using (active);
grant select (slug, title, points) on public.recipes to authenticated;
grant select on public.recipes to service_role;

insert into public.recipes (slug, title, episode) values ('dubai-choc-cream-of-rice', 'Dubai Choc Cream of Rice', 3);

-- 2. One row per member and recipe: the primary key is "once per recipe". Review
-- columns are as on share_claims. Members read their own row's recipe and time only.
create table public.recipe_shares (
  member_id uuid not null references public.members on delete cascade,
  recipe_slug text not null references public.recipes,
  id uuid not null default gen_random_uuid() unique,
  created_at timestamptz not null default now(),
  review_state text not null default 'new' check (review_state in ('new', 'seen', 'reversed')),
  reviewed_at timestamptz,
  reviewed_by text check (reviewed_by is null or char_length(reviewed_by) <= 80),
  review_note text check (review_note is null or char_length(review_note) <= 200),
  primary key (member_id, recipe_slug)
);
create index recipe_shares_review_new on public.recipe_shares (created_at desc) where review_state = 'new';
alter table public.recipe_shares enable row level security;
revoke all on public.recipe_shares from public, anon, authenticated;
create policy "member reads own recipe shares" on public.recipe_shares
  for select to authenticated using (member_id = (select public.current_member_id()));
grant select (recipe_slug, created_at) on public.recipe_shares to authenticated;
grant select on public.recipe_shares to service_role;

-- 3. The member's claim. Linked and current members only (as survivor_claim_share),
-- no Survivor membership needed. 'already' when this recipe was claimed before, even
-- if staff later took the points back (the row stays, so it cannot be claimed again).
-- 'invalid' for a slug that is unknown or inactive. points is what THIS call added to
-- the member's balance: the recipe's points when claimed, 0 when already.
create or replace function public.claim_recipe_share(p_slug text)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_member uuid := public.current_member_id();
  v_recipe public.recipes;
  v_rows int;
begin
  if v_member is null then return jsonb_build_object('result', 'not_linked'); end if;
  if not public.member_current(v_member) then return jsonb_build_object('result', 'not_current'); end if;
  if not public.take_rate_limit('recipe-share:' || v_member::text, 10, 60) then
    return jsonb_build_object('result', 'limited');
  end if;
  select * into v_recipe from public.recipes where slug = p_slug and active;
  if v_recipe.slug is null then return jsonb_build_object('result', 'invalid'); end if;

  insert into public.recipe_shares (member_id, recipe_slug) values (v_member, v_recipe.slug) on conflict do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return jsonb_build_object('result', 'already', 'points', 0); end if;
  if v_recipe.points > 0 then
    insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
      values (v_member, v_recipe.points, 'Shared your Fuel the Asset recipe', 'recipe_share', v_member::text || ':' || v_recipe.slug);
  end if;
  return jsonb_build_object('result', 'claimed', 'points', v_recipe.points);
end $$;
revoke all on function public.claim_recipe_share(text) from public, anon;
grant execute on function public.claim_recipe_share(text) to authenticated;

-- 4. Staff review: recipe shares join the story shares on the same list, the same
-- badge and the same review function. The old output fields are unchanged; two are
-- ADDED at the end: kind ('story' | 'recipe') and recipe_title (null for a story).
-- A recipe share has no season week, so week_start is the Monday of the week it was
-- claimed in (gym time zone). points is what the share's ledger row paid.
drop function public.admin_share_claims(text, int);
create function public.admin_share_claims(p_state text, p_limit int)
returns table (id uuid, member_number text, week_start date, claimed_at timestamptz, points int,
               review_state text, reviewed_at timestamptz, reviewed_by text, review_note text,
               kind text, recipe_title text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_state is null or p_state not in ('new', 'all') then
    raise exception 'invalid share state';
  end if;
  return query
    select u.id, u.member_number, u.week_start, u.claimed_at, u.points,
           u.review_state, u.reviewed_at, u.reviewed_by, u.review_note, u.kind, u.recipe_title
    from (
      select c.id, m.clubfit_member_id as member_number, c.week_start, c.created_at as claimed_at,
             coalesce((select sum(l.amount) from public.points_ledger l
                       where l.source_type = 'story_share' and l.source_id = c.member_id::text || ':' || c.week_start::text), 0)::int as points,
             c.review_state, c.reviewed_at, c.reviewed_by, c.review_note, 'story'::text as kind, null::text as recipe_title
      from public.share_claims c
      left join public.members m on m.id = c.member_id
      union all
      select r.id, m.clubfit_member_id, date_trunc('week', r.created_at at time zone (select s.timezone from public.settings s limit 1))::date, r.created_at,
             coalesce((select sum(l.amount) from public.points_ledger l
                       where l.source_type = 'recipe_share' and l.source_id = r.member_id::text || ':' || r.recipe_slug), 0)::int,
             r.review_state, r.reviewed_at, r.reviewed_by, r.review_note, 'recipe'::text, rc.title
      from public.recipe_shares r
      join public.recipes rc on rc.slug = r.recipe_slug
      left join public.members m on m.id = r.member_id
    ) u
    where p_state = 'all' or u.review_state = 'new'
    order by u.claimed_at desc, u.id
    limit least(greatest(coalesce(p_limit, 50), 1), 50);
end $$;

create or replace function public.admin_share_new_count()
returns int
language sql stable security definer set search_path = ''
as $$ select ((select count(*) from public.share_claims where review_state = 'new')
            + (select count(*) from public.recipe_shares where review_state = 'new'))::int $$;

-- admin_share_review as in 20261205180000, now for either kind: the id is looked up
-- among story shares first, then recipe shares. A recipe share's reversal is one
-- negative ledger row ('recipe_share_reversed', the share's id), unique like the
-- story one, so it can happen once. Nothing else about the rules changes: seen is
-- new -> seen (a repeat is a no-op, a reversed one is 'already_reversed'); reverse
-- is once (a repeat is ok with 0); the request id is claimed in the same
-- transaction as the work. Balance: my_points_balance() is a plain sum with no
-- floor, and nothing spends points yet.
create or replace function public.admin_share_review(p_id uuid, p_action text, p_note text, p_actor text, p_request_id uuid)
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_actor text := btrim(coalesce(p_actor, ''));
  v_hash text;
  v_rows int;
  v_existing public.admin_requests;
  v_claim public.share_claims;
  v_recipe public.recipe_shares;
  v_kind text;
  v_member uuid;
  v_state text;
  v_points int;
  v_response jsonb;
begin
  if p_id is null or p_request_id is null or coalesce(p_action, '') not in ('seen', 'reverse')
     or char_length(v_actor) not between 1 and 80 or (v_note is not null and char_length(v_note) > 200) then
    return jsonb_build_object('result', 'invalid');
  end if;
  v_hash := encode(sha256(convert_to(jsonb_build_array(p_id, p_action, v_note, v_actor)::text, 'UTF8')), 'hex');

  insert into public.admin_requests (request_id, action, body_hash) values (p_request_id, 'share_review', v_hash)
    on conflict (request_id) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then
    select * into v_existing from public.admin_requests where request_id = p_request_id;
    if v_existing.action <> 'share_review' or v_existing.body_hash is distinct from v_hash then
      return jsonb_build_object('result', 'request_id_conflict');
    end if;
    -- The claim and its answer commit together, so a committed claim always has its answer.
    return coalesce(v_existing.response, jsonb_build_object('result', 'in_progress'));
  end if;

  -- Lock the share, so two reviews of the same share take turns.
  select * into v_claim from public.share_claims where id = p_id for update;
  if found then
    v_kind := 'story';
    v_member := v_claim.member_id;
    v_state := v_claim.review_state;
    select coalesce(sum(l.amount), 0)::int into v_points from public.points_ledger l
      where l.source_type = 'story_share' and l.source_id = v_claim.member_id::text || ':' || v_claim.week_start::text;
  else
    select * into v_recipe from public.recipe_shares where id = p_id for update;
    if found then
      v_kind := 'recipe';
      v_member := v_recipe.member_id;
      v_state := v_recipe.review_state;
      select coalesce(sum(l.amount), 0)::int into v_points from public.points_ledger l
        where l.source_type = 'recipe_share' and l.source_id = v_recipe.member_id::text || ':' || v_recipe.recipe_slug;
    end if;
  end if;

  if v_kind is null then
    v_response := jsonb_build_object('result', 'not_found');
  else
    update public.admin_requests set member_id = v_member where request_id = p_request_id;

    if p_action = 'seen' then
      if v_state = 'reversed' then
        v_response := jsonb_build_object('result', 'already_reversed', 'id', p_id, 'review_state', 'reversed', 'points_reversed', 0);
      else
        if v_state = 'new' then
          if v_kind = 'story' then
            update public.share_claims set review_state = 'seen', reviewed_at = now(), reviewed_by = v_actor, review_note = v_note where id = p_id;
          else
            update public.recipe_shares set review_state = 'seen', reviewed_at = now(), reviewed_by = v_actor, review_note = v_note where id = p_id;
          end if;
          insert into public.admin_audit (staff_name, action, target_type, target_id, details)
            values (v_actor, 'share.seen', case when v_kind = 'story' then 'share_claim' else 'recipe_share' end, p_id::text, '{}'::jsonb);
        end if;
        v_response := jsonb_build_object('result', 'ok', 'id', p_id, 'review_state', 'seen', 'points_reversed', 0);
      end if;
    elsif v_state = 'reversed' then
      v_response := jsonb_build_object('result', 'ok', 'id', p_id, 'review_state', 'reversed', 'points_reversed', 0);
    else
      if v_points > 0 then
        insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
          values (v_member, -v_points,
                  case when v_kind = 'story' then 'Story share removed by staff' else 'Recipe share removed by staff' end,
                  case when v_kind = 'story' then 'share_reversed' else 'recipe_share_reversed' end, p_id::text)
          on conflict (source_type, source_id) do nothing;
        get diagnostics v_rows = row_count;
        if v_rows = 0 then v_points := 0; end if;
      else
        v_points := 0;
      end if;
      if v_kind = 'story' then
        update public.share_claims set review_state = 'reversed', reviewed_at = now(), reviewed_by = v_actor,
          review_note = coalesce(v_note, review_note) where id = p_id;
      else
        update public.recipe_shares set review_state = 'reversed', reviewed_at = now(), reviewed_by = v_actor,
          review_note = coalesce(v_note, review_note) where id = p_id;
      end if;
      insert into public.admin_audit (staff_name, action, target_type, target_id, details)
        values (v_actor, 'share.reverse', case when v_kind = 'story' then 'share_claim' else 'recipe_share' end, p_id::text,
                jsonb_build_object('points', v_points));
      v_response := jsonb_build_object('result', 'ok', 'id', p_id, 'review_state', 'reversed', 'points_reversed', v_points);
    end if;
  end if;

  update public.admin_requests set response = v_response where request_id = p_request_id;
  return v_response;
end $$;

revoke all on function public.admin_share_claims(text, int) from public, anon, authenticated;
grant execute on function public.admin_share_claims(text, int) to service_role;
revoke all on function public.admin_share_new_count() from public, anon, authenticated;
grant execute on function public.admin_share_new_count() to service_role;
revoke all on function public.admin_share_review(uuid, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.admin_share_review(uuid, text, text, text, uuid) to service_role;
