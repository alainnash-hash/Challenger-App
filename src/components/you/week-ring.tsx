import { ringNote, type ProfileData } from "@/lib/domain/profile";

const RADIUS = 46;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

// "This week": session days so far (check-ins and away workouts, Nash 4 Dec) against the weekly target.
// Home's core mission counts check-ins only. A holiday week draws in the holiday blue.
export function WeekRing({ week, streak }: { week: ProfileData["week"]; streak: number }) {
  const ratio = Math.min(1, week.sessions / week.target);
  return (
    <section className="home-card you-week" aria-labelledby="you-week-heading">
      <svg className="you-ring" width="128" height="128" viewBox="0 0 128 128" role="img" aria-label={`${week.sessions} of ${week.target} sessions this week`}>
        <circle cx="64" cy="64" r={RADIUS} fill="none" stroke="var(--border)" strokeWidth="12" />
        {week.sessions > 0 && <circle className="you-ring-arc" cx="64" cy="64" r={RADIUS} fill="none" stroke={week.holiday ? "var(--blue)" : "var(--primary)"} strokeWidth="12" strokeLinecap="round"
          strokeDasharray={`${ratio * CIRCUMFERENCE} ${CIRCUMFERENCE}`} transform="rotate(-90 64 64)" />}
        <text className="you-ring-number" x="64" y="68" textAnchor="middle">{week.sessions}</text>
        <text className="you-ring-of" x="64" y="88" textAnchor="middle">of {week.target}</text>
      </svg>
      <div className="you-week-copy">
        <p className="home-muted">This week</p>
        <h2 id="you-week-heading">{week.sessions === 0 && !week.holiday ? "No sessions yet" : `${week.sessions} ${week.sessions === 1 ? "session" : "sessions"}`}</h2>
        <p className="you-week-note">{ringNote(week)}</p>
        <p className="home-muted">{streak > 0 ? `${streak} ${streak === 1 ? "week" : "weeks"} in a row` : "Your streak starts when you hit your weekly target."}</p>
      </div>
    </section>
  );
}
