import Link from "next/link";
import { Check, Share2 } from "lucide-react";
import type { HomeDashboardData } from "@/lib/domain/home";
import { HolidayPass } from "./holiday-pass";
import { SurvivorShare } from "./survivor-share";
import { TiltCard } from "./tilt-card";
import { UnderwaterLogo } from "./underwater-logo";

type Season = NonNullable<HomeDashboardData["season"]>;
const numbers = new Intl.NumberFormat("en-AU");
const startDate = new Intl.DateTimeFormat("en-AU", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });

// Summer Survivor on Missions (rules v1, Nash 4 Dec): the season strip, this
// week's mission, Share to your story and holiday mode. Every button is a plain
// form, so it works before the page's scripts load.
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
          <form method="post" action="/api/survivor/join"><button type="submit" className="survivor-button">Join Survivor</button></form>
        </TiltCard>
      ) : season.lapsed ? (
        <p className="account-notice" role="status">Your membership isn’t current, so Survivor is paused. Please see reception.</p>
      ) : <>
        {season.mission && <MissionCard mission={season.mission} week={season.week} running={season.running} starts={starts} />}
        {season.running && season.share && (
          <TiltCard max={4} className="missions-card" aria-labelledby="survivor-share-heading">
            <div className="survivor-card-top"><Share2 size={20} aria-hidden="true" /><span className="missions-points">+{numbers.format(season.share.points)} weekly</span></div>
            <h3 id="survivor-share-heading">Share to your story</h3>
            <p className="missions-muted">Your phone makes an image of your progress for your Instagram story. Nothing is uploaded.</p>
            <SurvivorShare sessions={season.sessions} target={season.target} week={season.week} weeks={season.weeks}
              name={season.name} points={season.share.points} claimed={season.share.claimed} />
          </TiltCard>
        )}
        {season.running && season.holiday && <HolidayPass holiday={season.holiday} />}
      </>}
    </section>
  );
}

function MissionCard({ mission, week, running, starts }: { mission: NonNullable<Season["mission"]>; week: number; running: boolean; starts: string | null }) {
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
          : <form method="post" action="/api/survivor/gym-mission"><input type="hidden" name="mission" value={mission.id} />
            <button type="submit" className="survivor-button">Mark as done</button></form>}
    </TiltCard>
  );
}
