import { missionProgressRatio, type HomeDashboardData } from "@/lib/domain/home";
import { TiltCard } from "./tilt-card";

// The season card from design/Main.dc.html. Its two buttons ("Choose tee",
// "View season") are left out until those screens exist.
export function SeasonCard({ season }: { season: NonNullable<HomeDashboardData["season"]> }) {
  const remaining = Math.max(season.target - season.sessions, 0);

  return (
    <TiltCard max={9} className="season-card" aria-labelledby="season-heading">
      <svg className="season-sun" width="190" height="122" viewBox="0 0 190 122" aria-hidden="true">
        <circle cx="118" cy="86" r="54" fill="none" stroke="var(--season-coral)" strokeWidth="1.5" />
        <circle cx="118" cy="86" r="38" fill="#F7C9A8" />
        <rect x="0" y="86" width="190" height="36" fill="var(--season-sand)" />
        <path d="M20 86h170" stroke="#1F1A14" strokeWidth="1" opacity="0.3" />
        <path d="M54 98c9-5 18-5 27 0s18 5 27 0 18-5 27 0 18 5 27 0" fill="none" stroke="var(--season-teal)" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M84 110c9-5 18-5 27 0s18 5 27 0 18-5 27 0" fill="none" stroke="var(--season-teal)" strokeWidth="1.6" strokeLinecap="round" opacity="0.55" />
      </svg>
      <p className="season-label">{season.label} · Week {season.week} of {season.weeks}</p>
      <h2 id="season-heading">{season.name}</h2>
      <p className="season-copy">Your check-ins and missions count automatically.</p>
      <div className="season-progress">
        <p><strong>{season.sessions} of {season.target} sessions</strong>
          <span>{remaining > 0 ? `${remaining} to your ${season.reward}` : `Your ${season.reward} is earned`}</span></p>
        <div className="season-bar" role="progressbar" aria-label={`${season.name} sessions`}
          aria-valuemin={0} aria-valuemax={season.target} aria-valuenow={Math.min(season.sessions, season.target)}
          aria-valuetext={`${season.sessions} of ${season.target} sessions`}>
          <div style={{ width: `${missionProgressRatio(season.sessions, season.target) * 100}%` }} />
        </div>
      </div>
    </TiltCard>
  );
}
