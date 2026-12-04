-- Timed away workouts, step B (Jimmy's deploy order, 4 Dec). The app that uses
-- Start / Finish (migration 20261205200000) is live, so the 20-minute path is
-- now the only way in: members can no longer log an away workout directly.
-- The function stays for the server (and any staff tool), unchanged.
revoke execute on function public.survivor_log_away(text) from authenticated;
