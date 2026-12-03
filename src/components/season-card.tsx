import { missionProgressRatio, type HomeDashboardData } from "@/lib/domain/home";
import { TiltCard } from "./tilt-card";
import { UnderwaterLogo } from "./underwater-logo";

// The season card: the layout and copy of design/Main.dc.html over the same
// lagoon water as the sign-in page (Nash chose lagoon touches in the app). Its
// two buttons ("Choose tee", "View season") are left out until those screens exist.
export function SeasonCard({ season }: { season: NonNullable<HomeDashboardData["season"]> }) {
  const remaining = Math.max(season.target - season.sessions, 0);

  return (
    <TiltCard max={9} className="season-card" aria-labelledby="season-heading">
      <UnderwaterLogo className="season-water" logo={false} interactive="card" />
      <p className="season-label">{season.label} · Week {season.week} of {season.weeks}</p>
      <h2 id="season-heading">{season.name}</h2>
      <p className="season-copy">Your check-ins and missions count automatically.</p>
      <div className="season-progress">
        <p><strong>{season.sessions} of {season.target} sessions</strong>
          <span>{remaining > 0 ? `${remaining} ${remaining === 1 ? "session" : "sessions"} to your ${season.reward}` : `Your ${season.reward} is earned`}</span></p>
        <div className="season-bar" role="progressbar" aria-label={`${season.name} sessions`}
          aria-valuemin={0} aria-valuemax={season.target} aria-valuenow={Math.min(season.sessions, season.target)}
          aria-valuetext={`${season.sessions} of ${season.target} sessions`}>
          <div style={{ width: `${missionProgressRatio(season.sessions, season.target) * 100}%` }} />
        </div>
      </div>
    </TiltCard>
  );
}
