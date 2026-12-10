import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { missionProgressRatio, type HomeDashboardData } from "@/lib/domain/home";
import { goalText } from "@/lib/domain/season-goal";
import { singletReached } from "@/lib/domain/singlet";
import { ActionForm } from "./action-form";
import { BoardOptIn } from "./board-opt-in";
import { SingletPanel } from "./singlet-panel";
import { TiltCard } from "./tilt-card";
import { UnderwaterLogo } from "./underwater-logo";

const numbers = new Intl.NumberFormat("en-AU");
const startDate = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

// The season card: the layout and copy of design/Main.dc.html over the same
// lagoon water as the sign-in page (Nash chose lagoon touches in the app).
// Summer Survivor (rules v1, Nash 4 Dec): opt-in with "Join Survivor"; the
// reward reads "coming soon" until Nash decides it.
export function SeasonCard({ season }: { season: NonNullable<HomeDashboardData["season"]> }) {
  const remaining = Math.max(season.target - season.sessions, 0);
  const targetPoints = season.targetPoints ?? 0;
  const withPoints = targetPoints > 0;
  const points = typeof season.points === "number" ? Math.max(season.points, 0) : null;
  const starts = !season.running && season.startsOn ? startDate.format(new Date(`${season.startsOn}T00:00:00Z`)) : null;

  return (
    <TiltCard max={9} device className="season-card" aria-labelledby="season-heading">
      <UnderwaterLogo className="season-water" logo={false} interactive="card" />
      {/* A tap anywhere on the card opens the prizes (Nash, 7 Dec); the visible link below is the same place, for keyboards and screen readers. */}
      <Link className="season-prizes-hit" href="/rewards" tabIndex={-1} aria-hidden="true" />
      <p className="season-label">{season.label} · {starts ? `Starts ${starts}` : season.week === 0 ? "Pre-season" : `Week ${season.week} of ${season.weeks}`}</p>
      <h2 id="season-heading">{season.name}</h2>
      {season.joined ? <>
        {/* Only a line that changes what to expect; the bar says the rest (Nash, 8 Dec: "if no need dont add"). */}
        {season.lapsed ? <p className="season-copy">Your membership isn’t current, so Survivor is paused.</p>
          // The pre-season is practice (Nash, 4 Dec); its days don't count from week 1.
          : season.week === 0 && season.weekOneOn ? <p className="season-copy">Pre-season is practice. Your count starts {startDate.format(new Date(`${season.weekOneOn}T00:00:00Z`))}.</p>
          : null}
        <div className="season-progress">
          <p><strong>{season.sessions} of {season.target} sessions</strong>
            <span>{season.coach ? (season.singletSize ? null : "Pick your singlet size") : season.reward === null ? "Survivor reward: coming soon"
              : withPoints ? (singletReached(season) ? `Your ${season.reward} is earned` : `Hit both for your ${season.reward}`)
              : remaining > 0 ? `${remaining} ${remaining === 1 ? "session" : "sessions"} to your ${season.reward}` : `Your ${season.reward} is earned`}</span></p>
          <div className="season-bar" role="progressbar" aria-label={`${season.name} sessions`}
            aria-valuemin={0} aria-valuemax={season.target} aria-valuenow={Math.min(season.sessions, season.target)}
            aria-valuetext={`${season.sessions} of ${season.target} sessions`}>
            <div style={{ width: `${missionProgressRatio(season.sessions, season.target) * 100}%` }} />
          </div>
          {/* Evan's season: points are the second half of the finish line. */}
          {withPoints && points !== null && <>
            <p><strong>{numbers.format(points)} of {numbers.format(targetPoints)} points</strong></p>
            <div className="season-bar" role="progressbar" aria-label={`${season.name} points`}
              aria-valuemin={0} aria-valuemax={targetPoints} aria-valuenow={Math.min(points, targetPoints)}
              aria-valuetext={`${points} of ${targetPoints} points`}>
              <div style={{ width: `${missionProgressRatio(points, targetPoints) * 100}%` }} />
            </div>
          </>}
        </div>
        {/* Before the target there is no singlet UI at all. */}
        {singletReached(season) && !season.coach && <SingletPanel season={season.name} target={season.target} endsOn={season.endsOn} running={season.running} singletSize={season.singletSize ?? null} />}
      </> : <>
        <p className="season-copy">{goalText(season)} by the end of the season. Visits, away workouts and gym missions count as sessions{withPoints ? "; everything you earn counts as points" : ""}.</p>
        <ActionForm className="season-join" action="/api/survivor/join">
          {!season.coach && <BoardOptIn />}
          <button type="submit">Join Survivor</button>
          <span>{season.reward === null ? "Survivor reward: coming soon" : `Finish for your ${season.reward}`}</span>
        </ActionForm>
      </>}
      <Link className="season-prizes-link" href="/rewards">Prizes and how to win<ChevronRight size={16} aria-hidden="true" /></Link>
    </TiltCard>
  );
}
