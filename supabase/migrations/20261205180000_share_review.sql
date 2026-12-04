-- Story-share review for staff (Nash, 4 Dec): sharing to an Instagram story stays
-- on the honour system. "I shared to my story" still gives its points at once,
-- at most once a week; staff now get a review list with a count badge and can
-- mark a share Seen or take the points back ("Straight away, staff can undo").
-- Nothing can be checked automatically: the CRM has no story-mention flag and no
-- Instagram handle. Shapes agreed with Jimmy, 4 Dec.
--
-- Everything staff do here is a service_role-only function; members cannot call
-- them and cannot read the review columns.

-- 1. admin_requests learns the new action (the list is the one from 20261205120000, plus share_review).
alter table public.admin_requests drop constraint admin_requests_action_check;
alter table public.admin_requests add constraint admin_requests_action_check
  check (action in ('link', 'unlink', 'hide_post', 'hide_reply', 'mission_create', 'mission_update', 'mission_archive',
                    'workout_create', 'workout_archive', 'bonus_points', 'share_review'));

-- 2. share_claims: an id the dashboard can name a share by, and the review state.
-- The id comes from the default for every existing row; the primary key stays
-- (member_id, week_start), which is what makes "once a week" true.
alter table public.share_claims add column id uuid not null default gen_random_uuid();
alter table public.share_claims add constraint share_claims_id_key unique (id);
alter table public.share_claims add column review_state text not null default 'new'
  constraint share_claims_review_state_check check (review_state in ('new', 'seen', 'reversed'));
alter table public.share_claims add column reviewed_at timestamptz;
alter table public.share_claims add column reviewed_by text
  constraint share_claims_reviewed_by_check check (reviewed_by is null or char_length(reviewed_by) <= 80);
alter table public.share_claims add column review_note text
  constraint share_claims_review_note_check check (review_note is null or char_length(review_note) <= 200);
-- Claims that exist now are test claims: the badge starts at zero.
update public.share_claims set review_state = 'seen';
create index share_claims_review_new on public.share_claims (created_at desc) where review_state = 'new';

-- Members keep reading their own claim's week and time, nothing else: a table-wide
-- SELECT would hand them the reviewer's name, the note and the review state.
revoke select on public.share_claims from authenticated;
grant select (member_id, week_start, created_at) on public.share_claims to authenticated;

-- 3. Staff: the review list, newest first. p_state 'new' (waiting for a look) or
-- 'all'; at most 50 rows. points is what the share's ledger row paid (0 when the
-- ledger has no row for it). member_number is null if the member has since been unlinked.
create or replace function public.admin_share_claims(p_state text, p_limit int)
returns table (id uuid, member_number text, week_start date, claimed_at timestamptz, points int,
               review_state text, reviewed_at timestamptz, reviewed_by text, review_note text)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_state is null or p_state not in ('new', 'all') then
    raise exception 'invalid share state';
  end if;
  return query
    select c.id, m.clubfit_member_id, c.week_start, c.created_at,
           coalesce((select sum(l.amount) from public.points_ledger l
                     where l.source_type = 'story_share' and l.source_id = c.member_id::text || ':' || c.week_start::text), 0)::int,
           c.review_state, c.reviewed_at, c.reviewed_by, c.review_note
    from public.share_claims c
    left join public.members m on m.id = c.member_id
    where p_state = 'all' or c.review_state = 'new'
    order by c.created_at desc, c.id
    limit least(greatest(coalesce(p_limit, 50), 1), 50);
end $$;

-- Staff: how many shares are waiting for a look (the badge).
create or replace function public.admin_share_new_count()
returns int
language sql stable security definer set search_path = ''
as $$ select count(*)::int from public.share_claims where review_state = 'new' $$;

-- Staff: mark a share Seen, or take its points back.
--   'seen':    new -> seen. Already seen -> ok, nothing changes. Reversed -> 'already_reversed'.
--   'reverse': one negative ledger row (the amount the share paid) and state 'reversed'.
--              Already reversed -> ok with points_reversed 0.
-- The negative row's (source_type, source_id) is ('share_reversed', the claim's id),
-- which the ledger's unique constraint allows only once, so a share can never be
-- reversed twice. The claim row stays: the week remains used, so the member
-- cannot claim again that week.
-- Idempotent on p_request_id through admin_requests, in the same transaction as the
-- work: a repeat returns the first answer (points_reversed included); the same id
-- with a different request is 'request_id_conflict'. body_hash is the sha256 of the
-- JSON array [id, action, note, actor], so nothing can run together.
-- Balance: my_points_balance() is a plain sum with no floor, so a reversal after the
-- member has spent the points would leave a negative balance. Nothing spends points
-- yet (the shop is a preview); decide the rule before it does.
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

  -- Lock the claim, so two reviews of the same share take turns.
  select * into v_claim from public.share_claims where id = p_id for update;
  if not found then
    v_response := jsonb_build_object('result', 'not_found');
  else
    update public.admin_requests set member_id = v_claim.member_id where request_id = p_request_id;
    select coalesce(sum(l.amount), 0)::int into v_points from public.points_ledger l
      where l.source_type = 'story_share' and l.source_id = v_claim.member_id::text || ':' || v_claim.week_start::text;

    if p_action = 'seen' then
      if v_claim.review_state = 'reversed' then
        v_response := jsonb_build_object('result', 'already_reversed', 'id', v_claim.id, 'review_state', 'reversed', 'points_reversed', 0);
      else
        if v_claim.review_state = 'new' then
          update public.share_claims set review_state = 'seen', reviewed_at = now(), reviewed_by = v_actor, review_note = v_note
            where id = v_claim.id;
          insert into public.admin_audit (staff_name, action, target_type, target_id, details)
            values (v_actor, 'share.seen', 'share_claim', v_claim.id::text, '{}'::jsonb);
        end if;
        v_response := jsonb_build_object('result', 'ok', 'id', v_claim.id, 'review_state', 'seen', 'points_reversed', 0);
      end if;
    elsif v_claim.review_state = 'reversed' then
      v_response := jsonb_build_object('result', 'ok', 'id', v_claim.id, 'review_state', 'reversed', 'points_reversed', 0);
    else
      if v_points > 0 then
        insert into public.points_ledger (member_id, amount, reason, source_type, source_id)
          values (v_claim.member_id, -v_points, 'Story share removed by staff', 'share_reversed', v_claim.id::text)
          on conflict (source_type, source_id) do nothing;
        get diagnostics v_rows = row_count;
        if v_rows = 0 then v_points := 0; end if;
      else
        v_points := 0;
      end if;
      update public.share_claims set review_state = 'reversed', reviewed_at = now(), reviewed_by = v_actor,
        review_note = coalesce(v_note, review_note) where id = v_claim.id;
      insert into public.admin_audit (staff_name, action, target_type, target_id, details)
        values (v_actor, 'share.reverse', 'share_claim', v_claim.id::text, jsonb_build_object('points', v_points));
      v_response := jsonb_build_object('result', 'ok', 'id', v_claim.id, 'review_state', 'reversed', 'points_reversed', v_points);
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
