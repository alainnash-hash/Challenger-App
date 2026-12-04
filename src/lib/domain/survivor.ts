import { addDays } from "./attendance";

// Summer Survivor progress from a member's own rows (rules v1, Nash 4 Dec:
// ahp-sync outputs/rewards-connect/SUMMER-SURVIVOR-RULES-2026-12-04.md).
// At most one session per day, from attended days (any kind: this is the
// member's own count), away workouts and the days gym missions were done.
// Every number comes from the season row, never from code.

export type SurvivorRows = {
  season: {
    // opens_on: the pre-season's first day (Nash, 4 Dec: "all ready today"); null when there is none.
    id: string; name: string; label: string; opens_on: string | null; starts_on: string; ends_on: string; target_sessions: number;
    reward_text: string | null; away_per_week: number; holiday_weeks_max: number; mission_points: number; share_points: number;
  };
  // Live missions only (archived ones are left out when read). points: the mission's own, else the season's.
  missions: { id: string; week: number; title: string; body: string; place: "app" | "gym"; alt_title: string | null; alt_body: string | null; unlocks_on: string; points?: number | null }[];
  joined: boolean;
  // The member's own season_members.singlet_size; null until they give it.
  singletSize?: string | null;
  days: { local_date: string; kinds: string[] }[];
  away: { local_date: string }[];
  completions: { mission_id: string; completed_on: string }[];
  // Every holiday week used this season, and those ended early (back to the
  // gym, migration 20261205150000): still used, but not on.
  holidayWeeks: string[];
  endedHolidayWeeks?: string[];
  shareWeeks: string[];
  // A timed away workout still open (under 4 hours), from workout_starts.
  workoutStart?: { workout: AwayWorkout; startedAt: string } | null;
  recoveryAccess: boolean;
  // From the membership snapshot; false once ahp-sync says it has lapsed.
  current: boolean;
};

export type Survivor = {
  name: string; label: string; week: number; weeks: number; sessions: number; target: number;
  // startsOn: the first day anything shows (the pre-season); weekOneOn: when the real count starts.
  reward: string | null; joined: boolean; running: boolean; startsOn: string; weekOneOn: string; lapsed: boolean;
  // The season's last day: the singlet size can be changed until then.
  endsOn: string; singletSize: string | null;
  mission: { id: string; title: string; body: string; place: "app" | "gym"; points: number; done: boolean } | null;
  share: { points: number; claimed: boolean };
  // from/to: the days of this season week (the holiday pass shows them).
  holiday: { on: boolean; weeksUsed: number; weeksMax: number; awayThisWeek: number; awayMax: number; loggedToday: boolean; from: string; to: string;
    running?: { workout: AwayWorkout; startedAt: string } };
};

export type AwayWorkout = "run" | "walk" | "swim" | "ride" | "home" | "other";

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export function survivorProgress(rows: SurvivorRows, today: string): Survivor {
  const { season } = rows;
  const opens = season.opens_on ?? season.starts_on;
  const inSeason = (date: string) => date >= opens && date <= season.ends_on;
  // 7 Dec to 25 Jan is 7 weeks; the final Monday belongs to week 7.
  const weeks = Math.max(1, Math.floor(daysBetween(season.starts_on, season.ends_on) / 7));
  // Week 0 is the pre-season (opens_on up to the day before starts_on).
  const preSeason = today < season.starts_on && season.opens_on !== null && today >= season.opens_on;
  const week = preSeason ? 0 : Math.min(Math.max(Math.floor(daysBetween(season.starts_on, today) / 7) + 1, 1), weeks);
  const running = inSeason(today);

  const gymMissions = new Set(rows.missions.filter((mission) => mission.place === "gym").map((mission) => mission.id));
  // Only days that have happened count.
  // The pre-season is for testing (Nash, 4 Dec): its days show while it runs,
  // but from week 1 the count starts again on starts_on, like the singlet and
  // the rankings in the database.
  const countFrom = today >= season.starts_on ? season.starts_on : opens;
  const counts = (date: string) => inSeason(date) && date >= countFrom && date <= today;
  const sessionDays = new Set<string>();
  for (const day of rows.days) if (day.kinds.length > 0 && counts(day.local_date)) sessionDays.add(day.local_date);
  for (const away of rows.away) if (counts(away.local_date)) sessionDays.add(away.local_date);
  for (const done of rows.completions) if (gymMissions.has(done.mission_id) && counts(done.completed_on)) sessionDays.add(done.completed_on);

  const lapsed = !rows.current;
  const thisWeekMission = today <= season.ends_on && !lapsed ? rows.missions.find((mission) => mission.week === Math.max(week, 1)) : undefined;
  const useAlt = thisWeekMission && !rows.recoveryAccess && thisWeekMission.alt_title;
  const mission = thisWeekMission ? {
    id: thisWeekMission.id,
    title: useAlt ? thisWeekMission.alt_title! : thisWeekMission.title,
    body: useAlt ? thisWeekMission.alt_body ?? thisWeekMission.body : thisWeekMission.body,
    place: thisWeekMission.place,
    points: thisWeekMission.points ?? season.mission_points,
    done: rows.completions.some((done) => done.mission_id === thisWeekMission.id),
  } : null;

  // The season week, worked out from the season like the database does
  // (season_week_start): the final day belongs to the last week, which then
  // runs eight days.
  const thisWeek = week === 0 ? opens : addDays(season.starts_on, 7 * (week - 1));
  const endOfWeek = week === 0 ? addDays(season.starts_on, -1) : week === weeks ? season.ends_on : addDays(thisWeek, 6);
  const awayThisWeek = rows.away.filter((away) => away.local_date >= thisWeek && away.local_date <= endOfWeek).length;

  return {
    name: season.name, label: season.label, week, weeks, sessions: sessionDays.size, target: season.target_sessions,
    reward: season.reward_text, joined: rows.joined, running, startsOn: opens, weekOneOn: season.starts_on, lapsed, mission,
    endsOn: season.ends_on, singletSize: rows.singletSize ?? null,
    share: { points: season.share_points, claimed: rows.shareWeeks.includes(thisWeek) },
    holiday: {
      on: running && rows.holidayWeeks.includes(thisWeek) && !(rows.endedHolidayWeeks ?? []).includes(thisWeek), weeksUsed: rows.holidayWeeks.length, weeksMax: season.holiday_weeks_max,
      awayThisWeek, awayMax: season.away_per_week, loggedToday: rows.away.some((away) => away.local_date === today),
      from: thisWeek, to: endOfWeek,
      ...(rows.workoutStart ? { running: rows.workoutStart } : {}),
    },
  };
}
