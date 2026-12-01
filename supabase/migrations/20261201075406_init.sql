-- Enums
create type public.member_status as enum ('pending_link', 'active', 'inactive');
create type public.checkin_zone as enum ('front_door', 'recovery_room', 'class', 'other');

-- updated_at helper
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;

-- Settings: exactly one row
create table public.settings (
  id boolean primary key default true check (id),
  gym_name text not null default 'AHP',
  timezone text not null default 'Australia/Sydney',
  core_checkins_per_week int not null default 3 check (core_checkins_per_week between 1 and 7),
  points_checkin int not null default 10 check (points_checkin >= 0),
  points_recovery int not null default 15 check (points_recovery >= 0),
  points_core_mission int not null default 50 check (points_core_mission >= 0),
  points_all_missions_bonus int not null default 200 check (points_all_missions_bonus >= 0),
  holiday_max_days int not null default 28 check (holiday_max_days between 0 and 365),
  updated_at timestamptz not null default now()
);
insert into public.settings default values on conflict do nothing;

-- Members (linked to ClubFit through ahp-sync in Session 2)
create table public.members (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  clubfit_member_id text unique,
  first_name text,
  email text not null,
  nickname text check (nickname is null or char_length(nickname) between 2 and 24),
  show_on_leaderboard boolean not null default true,
  photo_consent boolean not null default false,
  status public.member_status not null default 'pending_link',
  membership_type text,
  entitlements jsonb not null default '{}'::jsonb,
  entitlements_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index members_email_lower_idx on public.members (lower(email));

-- Check-ins (arrive from ahp-sync in Session 3)
create table public.checkins (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  event_id text not null unique,
  occurred_at timestamptz not null,
  local_date date not null,
  zone public.checkin_zone not null,
  created_at timestamptz not null default now()
);
create index checkins_member_date_idx on public.checkins (member_id, local_date);

-- Points: append-only ledger. Balance = sum(amount). Never update rows.
create table public.points_ledger (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  amount int not null check (amount <> 0),
  reason text not null,
  source_type text not null,
  source_id text not null,
  created_at timestamptz not null default now(),
  unique (source_type, source_id)
);
create index points_ledger_member_idx on public.points_ledger (member_id);

-- Weekly streak record (week_start is always a Monday in gym time)
create table public.weekly_streaks (
  member_id uuid not null references public.members(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  core_met boolean not null default false,
  holiday_protected boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (member_id, week_start)
);

-- What each membership type sees (rows created from ahp-sync data in Session 2)
create table public.membership_rules (
  membership_type text primary key,
  show_recovery_missions boolean not null default true,
  coaching_offer text not null default 'hide' check (coaching_offer in ('hide', 'try_paid')),
  physio_offer text not null default 'hide' check (physio_offer in ('hide', 'try_paid')),
  notes text,
  updated_at timestamptz not null default now()
);

-- Staff actions log (written by admin endpoints from Session 2 on)
create table public.admin_audit (
  id uuid primary key default gen_random_uuid(),
  staff_name text not null,
  action text not null,
  target_type text,
  target_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- updated_at triggers
create trigger settings_updated_at before update on public.settings for each row execute function public.set_updated_at();
create trigger members_updated_at before update on public.members for each row execute function public.set_updated_at();
create trigger weekly_streaks_updated_at before update on public.weekly_streaks for each row execute function public.set_updated_at();
create trigger membership_rules_updated_at before update on public.membership_rules for each row execute function public.set_updated_at();

-- The signed-in member's id (active members only)
create or replace function public.current_member_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.members where auth_user_id = auth.uid() and status = 'active'
$$;
revoke all on function public.current_member_id() from public, anon;
grant execute on function public.current_member_id() to authenticated;

-- Row level security: on for every table. No policy = no access from the app.
alter table public.settings enable row level security;
alter table public.members enable row level security;
alter table public.checkins enable row level security;
alter table public.points_ledger enable row level security;
alter table public.weekly_streaks enable row level security;
alter table public.membership_rules enable row level security;
alter table public.admin_audit enable row level security;

-- Nothing for anonymous visitors
revoke all on all tables in schema public from anon;

create policy "members read settings" on public.settings
  for select to authenticated using (true);

create policy "member reads own row" on public.members
  for select to authenticated using (auth_user_id = (select auth.uid()));
create policy "member updates own row" on public.members
  for update to authenticated using (auth_user_id = (select auth.uid())) with check (auth_user_id = (select auth.uid()));
-- Members may only change these three columns themselves
revoke update on public.members from authenticated;
grant update (nickname, show_on_leaderboard, photo_consent) on public.members to authenticated;

create policy "member reads own checkins" on public.checkins
  for select to authenticated using (member_id = (select public.current_member_id()));
create policy "member reads own points" on public.points_ledger
  for select to authenticated using (member_id = (select public.current_member_id()));
create policy "member reads own streaks" on public.weekly_streaks
  for select to authenticated using (member_id = (select public.current_member_id()));
-- membership_rules and admin_audit: no policies on purpose (server only)
