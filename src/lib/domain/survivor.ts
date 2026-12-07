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
    // Evan's season (migration 20261206020000): the points a finisher needs too. 0 or absent: sessions only.
    target_points?: number | null;
    // Singlet pre-order: the last day a size can be changed (the order cut-off). Absent: no cut-off set.
    singlet_order_cutoff?: string | null;
  };
  // Live missions only (archived ones are left out when read). points: the mission's own, else the season's.
  // place "challenge": Evan's weekly challenges; proof says how one is done.
  missions: { id: string; week: number; title: string; body: string; place: MissionPlace; alt_title: string | null; alt_body: string | null; unlocks_on: string; points?: number | null;
    proof?: string | null }[];
  joined: boolean;
  // The member's own season_members.singlet_size; null until they give it.
  singletSize?: string | null;
  // The member's own three Game Plan goals (game_plan_goals), when written.
  gamePlan?: string[] | null;
  // Staff or on the not-competing list (i_compete said no): own progress, no singlet or prizes (Nash, 8 Dec).
  coach?: boolean;
  days: { local_date: string; kinds: string[] }[];
  away: { local_date: string }[];
  // result_seconds: the week-1 row time the member entered.
  completions: { mission_id: string; completed_on: string; result_seconds?: number | null }[];
  // The member's own season points (my_season_points), every point counted; null when unread.
  points?: number | null;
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
  // Season points so far (the member's own, private ones included) and the points a finisher needs (0: none).
  points: number | null; targetPoints: number;
  // startsOn: the first day anything shows (the pre-season); weekOneOn: when the real count starts.
  reward: string | null; joined: boolean; running: boolean; startsOn: string; weekOneOn: string; lapsed: boolean;
  // The season's last day: the singlet size can be changed until then.
  endsOn: string; singletSize: string | null;
  // The singlet order cut-off (the last day a size can be changed) and whether it has passed, in the gym's time.
  singletOrderBy?: string; singletLocked?: boolean;
  // The member's own Game Plan goals, when they have written them.
  gamePlan?: string[];
  // Staff and the not-competing list: never offered the singlet or prizes.
  coach?: boolean;
  mission: { id: string; title: string; body: string; place: MissionPlace; points: number; done: boolean; proof?: ChallengeProof; resultSeconds?: number } | null;
  // Every week's challenge, in order (Nash, 7 Dec: "list them down there maybe? likc
  // clickable"). from/to: the week's days; to is its deadline.
  challenges: SeasonChallenge[];
  share: { points: number; claimed: boolean };
  // from/to: the days of this season week (the holiday pass shows them).
  holiday: { on: boolean; weeksUsed: number; weeksMax: number; awayThisWeek: number; awayMax: number; loggedToday: boolean; from: string; to: string;
    running?: { workout: AwayWorkout; startedAt: string } };
};

export type ChallengeStatus = "this_week" | "done" | "upcoming" | "missed";
export type SeasonChallenge = { id: string; week: number; title: string; body: string; points: number; proof?: ChallengeProof;
  from: string; to: string; status: ChallengeStatus; resultSeconds?: number };

export type AwayWorkout ="run" | "walk" | "swim" | "ride" | "home" | "other";
export type MissionPlace = "app" | "gym" | "challenge";
// time: the member enters a time; scan: needs a gym visit that day; honour: a
// tick; staff / goals: staff tick it in the dashboard.
export const challengeProofs = ["time", "scan", "honour", "staff", "goals"] as const;
export type ChallengeProof = (typeof challengeProofs)[number];
const isProof = (value: unknown): value is ChallengeProof => challengeProofs.includes(value as ChallengeProof);

const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

export function survivorProgress(rows: SurvivorRows, today: string): Survivor {
  const { season } = rows;
  const opens = season.opens_on ?? season.starts_on;
  const inSeason = (date: string) => date >= opens && date <= season.ends_on;
  // 7 Dec to Sun 17 Jan is 42 days counting both ends: 6 weeks.
  const weeks = Math.max(1, Math.floor((daysBetween(season.starts_on, season.ends_on) + 1) / 7));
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
  const completion = thisWeekMission ? rows.completions.find((done) => done.mission_id === thisWeekMission.id) : undefined;
  const proof = thisWeekMission?.place === "challenge" && isProof(thisWeekMission.proof) ? thisWeekMission.proof : undefined;
  const mission = thisWeekMission ? {
    id: thisWeekMission.id,
    title: useAlt ? thisWeekMission.alt_title! : thisWeekMission.title,
    body: useAlt ? thisWeekMission.alt_body ?? thisWeekMission.body : thisWeekMission.body,
    place: thisWeekMission.place,
    points: thisWeekMission.points ?? season.mission_points,
    done: completion !== undefined,
    ...(proof ? { proof } : {}),
    ...(proof === "time" && typeof completion?.result_seconds === "number" ? { resultSeconds: completion.result_seconds } : {}),
  } : null;

  // The season week, worked out from the season like the database does
  // (season_week_start): the final day belongs to the last week, which then
  // runs eight days.
  const thisWeek = week === 0 ? opens : addDays(season.starts_on, 7 * (week - 1));
  const endOfWeek = week === 0 ? addDays(season.starts_on, -1) : week === weeks ? season.ends_on : addDays(thisWeek, 6);
  const awayThisWeek = rows.away.filter((away) => away.local_date >= thisWeek && away.local_date <= endOfWeek).length;

  // Evan's challenges, every week, read-only except this week's (the card above them).
  const challenges: SeasonChallenge[] = rows.missions.filter((item) => item.place === "challenge" && item.week >= 1 && item.week <= weeks)
    .sort((a, b) => a.week - b.week).map((item) => {
      const from = addDays(season.starts_on, 7 * (item.week - 1));
      const to = item.week === weeks ? season.ends_on : addDays(from, 6);
      const done = rows.completions.find((entry) => entry.mission_id === item.id);
      const status: ChallengeStatus = done ? "done" : running && week === item.week ? "this_week" : today < from ? "upcoming" : "missed";
      const itemProof = isProof(item.proof) ? item.proof : undefined;
      return { id: item.id, week: item.week, title: item.title, body: item.body, points: item.points ?? season.mission_points, from, to, status,
        ...(itemProof ? { proof: itemProof } : {}),
        ...(itemProof === "time" && typeof done?.result_seconds === "number" ? { resultSeconds: done.result_seconds } : {}) };
    });

  return {
    challenges,
    name: season.name, label: season.label, week, weeks, sessions: sessionDays.size, target: season.target_sessions,
    points: typeof rows.points === "number" ? rows.points : null, targetPoints: season.target_points ?? 0,
    reward: season.reward_text, joined: rows.joined, running, startsOn: opens, weekOneOn: season.starts_on, lapsed, mission,
    endsOn: season.ends_on, singletSize: rows.singletSize ?? null,
    ...(season.singlet_order_cutoff ? { singletOrderBy: season.singlet_order_cutoff, singletLocked: today > season.singlet_order_cutoff } : {}),
    ...(rows.gamePlan?.length === 3 ? { gamePlan: rows.gamePlan } : {}),
    ...(rows.coach ? { coach: true } : {}),
    share: { points: season.share_points, claimed: rows.shareWeeks.includes(thisWeek) },
    holiday: {
      on: running && rows.holidayWeeks.includes(thisWeek) && !(rows.endedHolidayWeeks ?? []).includes(thisWeek), weeksUsed: rows.holidayWeeks.length, weeksMax: season.holiday_weeks_max,
      awayThisWeek, awayMax: season.away_per_week, loggedToday: rows.away.some((away) => away.local_date === today),
      from: thisWeek, to: endOfWeek,
      ...(rows.workoutStart ? { running: rows.workoutStart } : {}),
    },
  };
}
