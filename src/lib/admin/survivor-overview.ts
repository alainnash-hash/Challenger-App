import { addDays, countsPublicly, type AttendanceKind } from "@/lib/domain/attendance";

// The Summer Survivor overview for the staff dashboard (shape agreed with
// Jimmy, 4 Dec): linked AND joined members only, keyed by gym member number;
// no names, emails or visit kinds. Pure, so the rules can be tested.
//   sessions: the member's own count (any kind), one per day, days that have happened.
//   publicSessions: what others may see: days with a gym, recovery or logged
//     visit (never physio- or coaching-only days), plus away workouts and gym-mission days.
//   onTrack: sessions >= round(target x elapsed days / season days), elapsed days
//     counted through yesterday (Melbourne), so nobody is off track at 6am.
//   publicPoints: season points others may see (no private bonuses, no clinic-only
//     days). reached also needs the points target, checked on the member's own total,
//     which is never sent: it would show private points (migration 20261206020000).

export type OverviewSeason = { id: string; name: string; opens_on: string | null; starts_on: string; ends_on: string; target_sessions: number; target_points?: number | null; singlet_order_cutoff?: string | null };
// coach: staff or on the not-competing list (Nash, 8 Dec: "use app, never compete"): never counted as earning the singlet.
export type OverviewMember = { id: string; memberNumber: string; joinedAt: string; singletSize?: string | null; coach?: boolean };
export type OverviewRows = {
  season: OverviewSeason | null;
  members: OverviewMember[];
  days: { member_id: string; local_date: string; kinds: string[] }[];
  away: { member_id: string; local_date: string }[];
  completions: { member_id: string; mission_id: string; completed_on: string }[];
  gymMissionIds: string[];
  holidayWeeks: { member_id: string; week_start: string }[];
  // Season points per member from week 1 (ledger_points): public, and their own total. Absent: 0.
  publicPoints?: { member_id: string; points: number }[];
  ownPoints?: { member_id: string; points: number }[];
};

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

// The season as the dashboard sees it, in the overview and the missions list alike.
export function seasonSummary(season: OverviewSeason, today: string) {
  const opens = season.opens_on ?? season.starts_on;
  const weeks = Math.max(1, Math.floor((daysBetween(season.starts_on, season.ends_on) + 1) / 7));
  const running = today >= opens && today <= season.ends_on;
  // 0 during the pre-season, 1-7 in season, null before it opens and after it ends (Jimmy, 4 Dec).
  const week = !running ? null : today < season.starts_on ? 0 : Math.min(Math.floor(daysBetween(season.starts_on, today) / 7) + 1, weeks);
  return { id: season.id, name: season.name, startsOn: season.starts_on, ...(season.opens_on ? { opensOn: season.opens_on } : {}), endsOn: season.ends_on, target: season.target_sessions, targetPoints: season.target_points ?? 0,
    // The last day (Melbourne) members can set or change their singlet size; absent when the season has none.
    ...(season.singlet_order_cutoff ? { singletOrderCutoff: season.singlet_order_cutoff } : {}), week };
}

export function survivorOverview(rows: OverviewRows, today: string) {
  const { season } = rows;
  if (!season) return { season: null, joined: 0, onTrack: 0, reached: 0, holidayNow: 0, members: [] };

  const opens = season.opens_on ?? season.starts_on;
  // The pre-season is for testing (Nash, 4 Dec): its days count while it runs,
  // then from week 1 the count starts again on starts_on, as in the app and
  // the database (own_season_sessions, the singlet and the rankings).
  const countFrom = today >= season.starts_on ? season.starts_on : opens;
  const counts = (date: string) => date >= countFrom && date <= season.ends_on && date <= today;
  const { week } = seasonSummary(season, today);
  const thisWeek = week === null ? null : week === 0 ? opens : addDays(season.starts_on, 7 * (week - 1));

  const seasonDays = daysBetween(opens, season.ends_on) + 1;
  const elapsed = Math.min(Math.max(daysBetween(opens, today), 0), seasonDays);
  const expected = Math.round((season.target_sessions * elapsed) / seasonDays);
  const gym = new Set(rows.gymMissionIds);
  const targetPoints = season.target_points ?? 0;
  const pointsOf = (list: { member_id: string; points: number }[] | undefined, id: string) => list?.find((row) => row.member_id === id)?.points ?? 0;

  const members = rows.members.map((member) => {
    const own = new Set<string>();
    const shown = new Set<string>();
    for (const day of rows.days) {
      if (day.member_id !== member.id || day.kinds.length === 0 || !counts(day.local_date)) continue;
      own.add(day.local_date);
      if (countsPublicly(day.kinds as AttendanceKind[])) shown.add(day.local_date);
    }
    for (const away of rows.away) if (away.member_id === member.id && counts(away.local_date)) { own.add(away.local_date); shown.add(away.local_date); }
    const done = rows.completions.filter((completion) => completion.member_id === member.id);
    for (const completion of done) if (gym.has(completion.mission_id) && counts(completion.completed_on)) { own.add(completion.completed_on); shown.add(completion.completed_on); }
    const sessions = own.size;
    return {
      memberNumber: member.memberNumber,
      joinedAt: member.joinedAt,
      sessions,
      publicSessions: shown.size,
      publicPoints: pointsOf(rows.publicPoints, member.id),
      target: season.target_sessions,
      onTrack: sessions >= expected,
      // Earned the singlet, and the size they picked (null until they pick).
      reached: !member.coach && sessions >= season.target_sessions && pointsOf(rows.ownPoints, member.id) >= targetPoints,
      singletSize: member.singletSize ?? null,
      holiday: thisWeek !== null && rows.holidayWeeks.some((row) => row.member_id === member.id && row.week_start === thisWeek),
      missionsDone: done.length,
      lastSessionDay: [...own].sort().at(-1) ?? null,
      ...(member.coach ? { coach: true } : {}),
    };
  });

  return {
    season: seasonSummary(season, today),
    joined: members.length,
    onTrack: members.filter((member) => member.onTrack).length,
    reached: members.filter((member) => member.reached).length,
    holidayNow: members.filter((member) => member.holiday).length,
    members,
  };
}
