import Link from "next/link";
import { Droplet, UserRoundCheck } from "lucide-react";
import { eligibleHomeMissions, missionProgressRatio } from "@/lib/domain/home";
import { missionsDashboardSchema, type MissionsDashboardData } from "@/lib/domain/missions";
import { MissionsTabs } from "./missions-tabs";
import { SurvivorMissions } from "./survivor-missions";
import { TiltCard } from "./tilt-card";
import { UnderwaterLogo } from "./underwater-logo";

const numbers = new Intl.NumberFormat("en-AU");

// A reminder that the season is running, on the same water as the Home card.
// Shown only for a member in the season.
function SeasonStrip({ season }: { season: NonNullable<MissionsDashboardData["season"]> }) {
  return (
    <section className="missions-season" aria-labelledby="missions-season-heading">
      <UnderwaterLogo className="missions-season-water" logo={false} interactive="card" />
      <p className="season-label">{season.label} · Week {season.week} of {season.weeks}</p>
      <h2 id="missions-season-heading">{season.name}</h2>
      <p className="missions-season-count">{numbers.format(season.sessions)} of {numbers.format(season.target)} sessions · missions count toward it</p>
    </section>
  );
}

export function MissionsDashboard({ data, state = "empty" }: {
  data?: unknown;
  state?: "empty" | "loading" | "error";
}) {
  const parsed = data == null ? null : missionsDashboardSchema.safeParse(data);
  const unavailable = state === "error" || (parsed !== null && !parsed.success);
  const progress = state === "loading" || unavailable ? null : parsed?.data;
  const core = progress?.core;
  const missions = progress ? eligibleHomeMissions(progress) : [];

  return (
    <div className="missions-dashboard" aria-busy={state === "loading"}>
      <header className="missions-heading"><h1>Missions</h1><p>Resets Monday</p></header>
      {!progress && <div className="missions-access">
        {unavailable ? <p role="alert">We couldn’t load your missions. Please try again.</p>
          : state === "loading" ? <p role="status">Loading your missions…</p>
          : <p>Your missions and progress will appear once your gym membership is linked.</p>}
        <Link href="/account" prefetch={false}>Open your account</Link>
      </div>}
      {progress?.season && (progress.season.share || progress.season.holiday || !progress.season.joined
        ? <SurvivorMissions season={progress.season} /> : <SeasonStrip season={progress.season} />)}
      <MissionsTabs weekly={<>
        {/* Quiet until a coach-set workout exists; the mockup's lime card is for a real one. */}
        <TiltCard max={4} className="missions-card" aria-labelledby="missions-workout-heading">
          <p className="missions-eyebrow">MISSION FOR TODAY</p>
          <h2 id="missions-workout-heading">Your next workout</h2>
          <p className="missions-muted">Your coach’s workouts will show here once they’re set.</p>
        </TiltCard>
        <TiltCard max={4} className="missions-core" aria-labelledby="missions-core-heading">
          <div className="missions-core-top"><p>CORE · KEEPS YOUR STREAK</p>
            <span role={core ? undefined : "img"} aria-label={core ? undefined : "Weekly check-in count unavailable"}>{core ? `${numbers.format(core.completed)} / ${numbers.format(core.target)}` : "—"}</span>
          </div>
          <h2 id="missions-core-heading">{core ? `Check in ${numbers.format(core.target)} times this week` : "Your weekly check-ins"}</h2>
          {core ? <div className="missions-progress" role="progressbar" aria-label="Weekly check-ins"
            aria-valuemin={0} aria-valuemax={core.target} aria-valuenow={Math.min(core.completed, core.target)}
            aria-valuetext={`${core.completed} of ${core.target} check-ins`}>
            <div style={{ width: `${missionProgressRatio(core.completed, core.target) * 100}%` }} />
          </div> : <p className="missions-muted">Your target and attendance will appear here.</p>}
        </TiltCard>
        <section className="missions-bonus" aria-labelledby="missions-bonus-heading">
          <h2 id="missions-bonus-heading">Bonus · picked for you this week</h2>
          {missions.length === 0 ? <div className="missions-card"><p className="missions-muted">{progress ? "New missions are on the way." : "Missions included in your membership will appear here."}</p></div> :
            <ul className="missions-list">{missions.map((mission) => <li className="missions-bonus-row" key={mission.kind}>
              <span className="missions-bonus-icon" data-kind={mission.kind}>
                {mission.kind === "recovery" ? <Droplet size={20} aria-hidden="true" /> : <UserRoundCheck size={20} aria-hidden="true" />}
              </span>
              <div className="missions-bonus-copy"><h3>{mission.kind === "recovery" ? "Try the recovery room" : "Book a 1:1 coaching session"}</h3>
                <p className="missions-muted">{mission.kind === "recovery" ? "Detected automatically" : "Points land once you attend"}</p>
              </div>
              <span className="missions-points">+{numbers.format(mission.points)}</span>
            </li>)}</ul>}
        </section>
      </>} challenges={<>
        <TiltCard max={4} className="missions-card" aria-labelledby="missions-monthly-heading">
          <h2 id="missions-monthly-heading">Monthly challenge</h2>
          <p className="missions-muted">Your monthly challenge and progress will appear here.</p>
        </TiltCard>
        <TiltCard max={4} className="missions-card" aria-labelledby="missions-explorer-heading">
          <p className="missions-eyebrow">EXPLORER PATH</p>
          <h2 id="missions-explorer-heading">Explore what’s included</h2>
          <p className="missions-muted">{progress ? "Your explorer path is on the way." : "Your explorer path will appear once your membership is linked."}</p>
        </TiltCard>
      </>} />
    </div>
  );
}
