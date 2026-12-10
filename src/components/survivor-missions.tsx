import type { ReactNode } from "react";
import Link from "next/link";
import { Check, Palmtree, Share2 } from "lucide-react";
import type { HomeDashboardData } from "@/lib/domain/home";
import { formatTime, goalText, progressText } from "@/lib/domain/season-goal";
import { ActionForm } from "./action-form";
import { BoardOptIn } from "./board-opt-in";
import { GamePlanGoals } from "./game-plan-goals";
import { HolidayThemeSync } from "./holiday-theme";
import { ChallengeRulesButton, SeasonChallenges } from "./season-challenges";
import { SurvivorShare } from "./survivor-share";
import { TiltCard } from "./tilt-card";
import { UnderwaterLogo } from "./underwater-logo";

type Season = NonNullable<HomeDashboardData["season"]>;
const numbers = new Intl.NumberFormat("en-AU");
const startDate = new Intl.DateTimeFormat("en-AU", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

// Summer Survivor on Missions (rules v1, Nash 4 Dec): the season strip, this
// week's mission and the story tag (+10). Holiday mode is on Home (Nash, 4 Dec);
// here a note says what it pauses. Buttons act in the background (ActionForm)
// and still work as plain forms before the page's scripts load. afterChallenge goes right under this week's card.
// The season list (with the retest link) is SurvivorChallenges, in the Challenges tab.
export function SurvivorMissions({ season, afterChallenge }: { season: Season; afterChallenge?: ReactNode }) {
  const starts = season.startsOn ? startDate.format(new Date(`${season.startsOn}T00:00:00Z`)) : null;
  return (
    <section className="survivor" aria-labelledby="missions-season-heading">
      <div className="missions-season">
        <UnderwaterLogo className="missions-season-water" logo={false} interactive="card" />
        <p className="season-label">{season.label} · {season.running ? (season.week === 0 ? "Pre-season" : `Week ${season.week} of ${season.weeks}`) : starts ? `Starts ${starts}` : "Finished"}</p>
        <h2 id="missions-season-heading">{season.name}</h2>
        <p className="missions-season-count">{progressText(season)} · {season.reward === null ? "Survivor reward: coming soon" : `finish for your ${season.reward}`}</p>
      </div>

      {!season.joined ? (
        <TiltCard max={4} className="missions-card" aria-labelledby="survivor-join-heading">
          <h3 id="survivor-join-heading">Join to start counting</h3>
          <p className="missions-muted">{goalText(season)} by the end of the season. Visits, away workouts and gym missions count as sessions, one a day{(season.targetPoints ?? 0) > 0 ? "; everything you earn counts as points" : ""}.</p>
          <ActionForm action="/api/survivor/join" className="missions-join">{!season.coach && <BoardOptIn />}<button type="submit" className="survivor-button">Join Survivor</button></ActionForm>
        </TiltCard>
      ) : season.lapsed ? (
        <p className="account-notice" role="status">Your membership isn’t current, so Survivor is paused. Please see reception.</p>
      ) : <>
        {season.mission && <MissionCard mission={season.mission} week={season.week} running={season.running} starts={starts} onHoliday={season.holiday?.on ?? false}
          challenge={season.challenges.find((item) => item.id === season.mission?.id)} goals={season.gamePlan} />}
        {season.mission && afterChallenge}
        {season.running && season.share && (
          <TiltCard max={4} className="missions-card" aria-labelledby="survivor-share-heading">
            <div className="survivor-card-top"><Share2 size={20} aria-hidden="true" /><span className="missions-points">+{numbers.format(season.share.points)} weekly</span></div>
            <h3 id="survivor-share-heading">Post a story, tag @assethp</h3>
            <p className="missions-muted">Post any story on Instagram, tag @assethp and add #summersurvivor, then tap Done. The gym checks tagged stories.</p>
            <SurvivorShare points={season.share.points} claimed={season.share.claimed} />
          </TiltCard>
        )}
        {/* Holiday mode itself is on Home now (Nash, 4 Dec); here it only explains what's paused. */}
        {season.running && season.holiday?.on && (
          <p className="survivor-holiday-note"><Palmtree size={18} aria-hidden="true" />
            <span>You’re on holiday this week, so gym missions and coach workouts are paused. <Link href="/">Back to the gym on Home</Link></span>
          </p>
        )}
      </>}
      {season.running && season.joined && !season.lapsed && season.holiday && <HolidayThemeSync until={season.holiday.on ? season.holiday.to ?? null : null} />}
    </section>
  );
}

type Mission = NonNullable<Season["mission"]>;
type Challenge = Season["challenges"][number];

// The side quest runs in week 6 (Evan's roadmap): that week's dates, when the season has one.
// The season's week-by-week list, in the Missions page's Challenges tab (Nash, 8 Dec: the tab was empty; this week's
// card stays at the top). Null when the member can't take part yet: the tab then says why.
export function SurvivorChallenges({ season, retest = false }: { season: Season; retest?: boolean }) {
  if (!season.joined || season.lapsed || season.challenges.length === 0) return null;
  const starts = season.startsOn ? startDate.format(new Date(`${season.startsOn}T00:00:00Z`)) : null;
  return <SeasonChallenges challenges={season.challenges}
    action={season.mission && season.challenges.some((item) => item.id === season.mission?.id && item.status === "this_week")
      ? <ChallengeAction mission={season.mission} running={season.running} onHoliday={season.holiday?.on ?? false} starts={starts} goals={season.gamePlan} /> : null}
    {...sideQuestWeek(season.challenges)} week={season.week} retest={retest} />;
}

function sideQuestWeek(challenges: Challenge[]) {
  const six = challenges.find((item) => item.week === 6);
  return { sideQuestFrom: six?.from ?? null, sideQuestTo: six?.to ?? null };
}

function MissionCard({ mission, week, running, starts, onHoliday, challenge, goals }: { mission: Mission; week: number; running: boolean; starts: string | null; onHoliday: boolean; challenge?: Challenge; goals?: readonly string[] }) {
  if (mission.place === "challenge") return <ChallengeCard mission={mission} week={week} running={running} starts={starts} onHoliday={onHoliday} challenge={challenge} goals={goals} />;
  // Only a card with something to do moves under a finger.
  const still = mission.done || !running || (mission.place !== "app" && onHoliday);
  return (
    <TiltCard max={4} still={still} className="missions-card survivor-mission" aria-labelledby="survivor-mission-heading">
      <div className="survivor-card-top"><p className="missions-eyebrow">{week === 0 ? "PRE-SEASON" : `WEEK ${week}`} MISSION · {mission.place === "app" ? "IN COMMUNITY" : "IN THE GYM"}</p>
        <span className="missions-points">+{numbers.format(mission.points)}</span></div>
      <h3 id="survivor-mission-heading">{mission.title}</h3>
      <p className="missions-muted">{mission.body}</p>
      {mission.done ? <p className="survivor-done"><Check size={18} aria-hidden="true" />Done this week</p>
        : !running ? <p className="missions-muted">Unlocks {starts ?? "soon"}.</p>
        : mission.place === "app"
          ? <Link className="survivor-button" href={`/community?mission=${mission.id}`}>Post in Community</Link>
          : onHoliday ? <p className="missions-muted">Paused while you’re on holiday.</p>
          : <ActionForm action="/api/survivor/gym-mission"><input type="hidden" name="mission" value={mission.id} />
            <button type="submit" className="survivor-button">Mark as done</button></ActionForm>}
    </TiltCard>
  );
}

// Evan's weekly challenges (Nash, 4 Dec: they replace our draft missions). How
// each is done comes from its proof: week 1's row is a time the member enters
// (beaten in week 6), the Countdown needs a door scan that day (the database
// checks), honour ones are a tick, and staff tick the rest in the dashboard.
const proofWhere: Record<NonNullable<Mission["proof"]>, string> = {
  time: "ENTER YOUR TIME", scan: "IN THE GYM", honour: "ANYWHERE", staff: "FRONT DESK", goals: "WITH A COACH",
};

function ChallengeCard({ mission, week, running, starts, onHoliday, challenge, goals }: { mission: Mission; week: number; running: boolean; starts: string | null; onHoliday: boolean; challenge?: Challenge; goals?: readonly string[] }) {
  const proof = mission.proof ?? "honour";
  // Staff- and coach-ticked ones, done ones and paused ones have nothing to tap.
  const still = mission.done || !running || proof === "staff" || (onHoliday && (proof === "time" || proof === "scan"));
  return (
    <TiltCard max={4} still={still} className="missions-card survivor-mission" aria-labelledby="survivor-mission-heading">
      <div className="survivor-card-top"><p className="missions-eyebrow">{week === 0 ? "PRE-SEASON" : `WEEK ${week}`} CHALLENGE · {proofWhere[proof]}</p>
        <span className="missions-points">+{numbers.format(mission.points)}</span></div>
      <h3 id="survivor-mission-heading">{mission.title}</h3>
      <p className="missions-muted">{mission.body}</p>
      {challenge && <ChallengeRulesButton challenge={challenge} />}
      <ChallengeAction mission={mission} running={running} starts={starts} onHoliday={onHoliday} goals={goals} />
    </TiltCard>
  );
}

// How this week's challenge is done: on its card, and in its sheet in the list below.
function ChallengeAction({ mission, running, starts, onHoliday, goals }: { mission: Mission; running: boolean; starts: string | null; onHoliday: boolean; goals?: readonly string[] }) {
  const proof = mission.proof ?? "honour";
  return <>
      {mission.done ? <p className="survivor-done"><Check size={18} aria-hidden="true" />
          {proof === "time" && mission.resultSeconds !== undefined ? `Your time: ${formatTime(mission.resultSeconds)}` : "Done this week"}</p>
        : !running ? <p className="missions-muted">Unlocks {starts ?? "soon"}.</p>
        // Holiday mode pauses the gym-based ones; the home-or-away ones still work.
        : onHoliday && (proof === "time" || proof === "scan") ? <p className="missions-muted">Paused while you’re on holiday.</p>
        : proof === "time" ? (
          <ActionForm action="/api/survivor/challenge" className="challenge-time">
            <input type="hidden" name="mission" value={mission.id} />
            <label><span>Minutes</span><input name="minutes" type="number" inputMode="numeric" min={0} max={120} required placeholder="4" /></label>
            <label><span>Seconds</span><input name="seconds" type="number" inputMode="numeric" min={0} max={59} required placeholder="05" /></label>
            <button type="submit" className="survivor-button">Save my time</button>
          </ActionForm>)
        : proof === "staff" ? <p className="missions-muted">The front desk ticks this off when your guest trains with you.</p>
        : proof === "goals" ? <GamePlanGoals goals={goals} />
        : <ActionForm action="/api/survivor/challenge"><input type="hidden" name="mission" value={mission.id} />
            <button type="submit" className="survivor-button">Mark as done</button></ActionForm>}
  </>;
}
