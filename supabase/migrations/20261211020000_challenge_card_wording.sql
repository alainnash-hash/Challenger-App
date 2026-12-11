-- The short line on three Summer Survivor challenge cards, brought in line with Nash's 11 Dec wording (already in
-- src/lib/domain/challenge-rules.ts, commits eae310d and a630e3e; Nash, 11 Dec: "do 3 fixes"). The card's short line
-- is the database body (20261206020000); the full rules come from challenge-rules.ts.
--   * Week 2, Christmas Countdown 25: "25 of each", not "25 reps" (three of the twelve are metres or calories).
--   * Week 4, The Summer K: 10,000 steps on at least 5 of the 7 days (was every day for 7 days).
--   * Week 6, 2027 Game Plan: book the coach check-in by Sun 17 Jan; the check-in itself can be later.
-- Content only: no points, proof or dates change. Each row is matched by its season, week, title and the exact old
-- text, so running it again changes nothing, and a line staff have since edited in the dashboard is left alone.
update public.season_missions sm
set body = t.new_body
from public.seasons s,
  (values
    (2, 'Christmas Countdown 25',
     '12 exercises × 25 reps, 35-minute cap. Do it in the gym: your door scan that day counts.',
     '12 exercises, 25 of each, 35-minute cap. Do it in the gym: your door scan that day counts.'),
    (4, 'The Summer K',
     '10,000 steps every day for 7 days.',
     '10,000 steps on at least 5 of the 7 days.'),
    (6, '2027 Game Plan',
     'Set 3 goals for the next 8 weeks and book a check-in with a coach.',
     'Set 3 goals for the next 8 weeks and book a check-in with a coach by Sun 17 Jan. The check-in itself can be later.')
  ) as t(week, title, old_body, new_body)
where s.slug = 'summer-survivor-2026'
  and sm.season_id = s.id
  and sm.week = t.week
  and sm.title = t.title
  and sm.body = t.old_body
  and sm.archived_at is null;
