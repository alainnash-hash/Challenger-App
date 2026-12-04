import Link from "next/link";
import { Check, Palmtree, Share2 } from "lucide-react";
import type { HomeDashboardData } from "@/lib/domain/home";
import { ActionForm } from "./action-form";
import { HolidayThemeSync } from "./holiday-theme";
import { SurvivorShare } from "./survivor-share";
import { TiltCard } from "./tilt-card";
import { UnderwaterLogo } from "./underwater-logo";

type Season = NonNullable<HomeDashboardData["season"]>;
const numbers = new Intl.NumberFormat("en-AU");
const startDate = new Intl.DateTimeFormat("en-AU", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

// Summer Survivor on Missions (rules v1, Nash 4 Dec): the season strip, this
// week's mission and Share to your story. Holiday mode is on Home (Nash, 4 Dec);
// here a note says what it pauses. Buttons act in the background (ActionForm)
// and still work as plain forms before the page's scripts load.
export function SurvivorMissions({ season }: { season: Season }) {
  const starts = season.startsOn ? startDate.format(new Date(`${season.startsOn}T00:00:00Z`)) : null;
  return (
    <section className="survivor" aria-labelledby="missions-season-heading">
      <div className="missions-season">
        <UnderwaterLogo className="missions-season-water" logo={false} interactive="card" />
        <p className="season-label">{season.label} · {season.running ? (season.week === 0 ? "Pre-season" : `Week ${season.week} of ${season.weeks}`) : starts ? `Starts ${starts}` : "Finished"}</p>
        <h2 id="missions-season-heading">{season.name}</h2>
        <p className="missions-season-count">{numbers.format(season.sessions)} of {numbers.format(season.target)} sessions · {season.reward === null ? "Survivor reward: coming soon" : `finish for your ${season.reward}`}</p>
      </div>

      {!season.joined ? (
        <TiltCard max={4} className="missions-card" aria-labelledby="survivor-join-heading">
          <h3 id="survivor-join-heading">Join to start counting</h3>
          <p className="missions-muted">{numbers.format(season.target)} sessions by the end of the season. Visits, away workouts and gym missions all count, one a day.</p>
          <ActionForm action="/api/survivor/join"><button type="submit" className="survivor-button">Join Survivor</button></ActionForm>
        </TiltCard>
      ) : season.lapsed ? (
        <p className="account-notice" role="status">Your membership isn’t current, so Survivor is paused. Please see reception.</p>
      ) : <>
        {season.mission && <MissionCard mission={season.mission} week={season.week} running={season.running} starts={starts} onHoliday={season.holiday?.on ?? false} />}
        {season.running && season.share && (
          <TiltCard max={4} className="missions-card" aria-labelledby="survivor-share-heading">
            <div className="survivor-card-top"><Share2 size={20} aria-hidden="true" /><span className="missions-points">+{numbers.format(season.share.points)} weekly</span></div>
            <h3 id="survivor-share-heading">Share to your story</h3>
            <p className="missions-muted">Your phone makes an image of your progress for your Instagram story. Nothing is uploaded.</p>
            <SurvivorShare sessions={season.sessions} target={season.target} week={season.week} weeks={season.weeks}
              name={season.name} points={season.share.points} claimed={season.share.claimed} />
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

function MissionCard({ mission, week, running, starts, onHoliday }: { mission: NonNullable<Season["mission"]>; week: number; running: boolean; starts: string | null; onHoliday: boolean }) {
  return (
    <TiltCard max={4} className="missions-card survivor-mission" aria-labelledby="survivor-mission-heading">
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
