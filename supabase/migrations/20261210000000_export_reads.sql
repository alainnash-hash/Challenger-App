-- The nightly backup (Nash, 8 Dec) reads every table through /api/admin/export with the server key. The first runs
-- failed (Jimmy, 10 Dec): these tables had every server-key right revoked when they were made, and workouts.note was
-- never granted to it. Read access only, so the export can copy them; nothing here lets the server key write.
grant select on public.sync_events, public.community_goal_progress, public.member_badges,
  public.benchmark_exercises, public.benchmark_entries to service_role;
grant select (note) on public.workouts to service_role;
