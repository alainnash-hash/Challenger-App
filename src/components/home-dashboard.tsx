import Image from "next/image";
import Link from "next/link";
import { Droplet, Target, UserRound, UserRoundCheck } from "lucide-react";
import { SeasonCard } from "./season-card";
import { TiltCard } from "./tilt-card";
import { UnderwaterLogo } from "./underwater-logo";
import { eligibleHomeMissions, homeDashboardSchema, missionProgressRatio } from "@/lib/domain/home";

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const numbers = new Intl.NumberFormat("en-AU");
const historyLabels = { completed: "core mission met", protected: "holiday protected", missed: "core mission not met" };

// Connect data only after a server adapter verifies an active linked member.
export function HomeDashboard({ data, state = "empty" }: {
  data?: unknown;
  state?: "empty" | "loading" | "error";
}) {
  const parsed = data == null ? null : homeDashboardSchema.safeParse(data);
  const unavailable = state === "error" || (parsed !== null && !parsed.success);
  const progress = state === "loading" || unavailable ? null : parsed?.data;
  const core = progress?.core;
  const missions = progress ? eligibleHomeMissions(progress) : [];
  const circumference = 2 * Math.PI * 34;

  return (
    <div className="home-dashboard" aria-busy={state === "loading"}>
      {/* The greeting sits on a band of lagoon water that fades into the dark page. */}
      <header className="page-heading home-heading">
        <UnderwaterLogo className="home-water" logo={false} interactive="card" />
        <Image src="/ahp-logo.png" alt="Asset Health & Performance" width={480} height={380} className="gym-logo" unoptimized priority />
        <h1>{progress?.displayName ? `Hi, ${progress.displayName}` : "Home"}</h1>
        <Link className="profile-link" href="/account" prefetch={false} aria-label="Account"><UserRound size={20} aria-hidden="true" /></Link>
      </header>

      {!progress && (
        <section className="home-intro" aria-labelledby="home-intro-heading">
          <h2 id="home-intro-heading">Your progress, in one place</h2>
          {unavailable ? <p role="alert">We couldn’t load your progress. Please try again.</p>
            : state === "loading" ? <p role="status">Loading your progress…</p>
            : <p>Your check-ins, streaks and points will appear here once your gym membership is linked.</p>}
          <Link href="/account" prefetch={false}>Open your account</Link>
        </section>
      )}

      {progress?.season && <SeasonCard season={progress.season} />}

      <TiltCard className="home-card home-progress" aria-labelledby="home-progress-heading">
        <h2 id="home-progress-heading" className="sr-only">Your progress</h2>
        <dl className="home-stats">
          <div>
            <dt>Weekly streak</dt>
            <dd className="home-streak">
              <span className="home-streak-number" role={progress ? undefined : "img"} aria-label={progress ? undefined : "Weekly streak unavailable"}>{progress ? numbers.format(progress.weeklyStreak) : "—"}</span>
              <span>{progress ? (progress.weeklyStreak === 1 ? "week in a row" : "weeks in a row") : "Not available yet"}</span>
            </dd>
          </div>
          <div className="home-points">
            <dt>Points</dt>
            <dd aria-label={progress ? undefined : "Points unavailable"}>{progress ? numbers.format(progress.points) : "—"}</dd>
          </div>
        </dl>
        {progress && progress.history.length > 0 ? (
          <ol className="home-history" aria-label="Recent weekly streak history">
            {progress.history.map((status, index) => <li key={index} data-status={status} aria-label={`Week ${index + 1}: ${historyLabels[status]}`} />)}
          </ol>
        ) : progress && <p className="home-muted">Your weekly streak history will appear here.</p>}
        <div className="home-streak-note"><Target size={20} aria-hidden="true" /><p>Keep checking in to build your weekly streak.</p></div>
      </TiltCard>

      <TiltCard max={4} className="home-card home-core" aria-labelledby="home-core-heading">
        <svg className="home-core-ring" width="84" height="84" viewBox="0 0 84 84" role="img"
          aria-label={core ? `${core.completed} of ${core.target} check-ins this week` : "Weekly check-in progress unavailable"}>
          <circle cx="42" cy="42" r="34" fill="none" stroke="var(--border)" strokeWidth="10" />
          {core && core.completed > 0 && <circle cx="42" cy="42" r="34" fill="none" stroke="var(--primary)" strokeWidth="10" strokeLinecap="round"
            strokeDasharray={`${missionProgressRatio(core.completed, core.target) * circumference} ${circumference}`} transform="rotate(-90 42 42)" />}
          <text x="42" y="48" textAnchor="middle">{core ? `${core.completed}/${core.target}` : "—"}</text>
        </svg>
        <div className="home-core-copy">
          <p className="home-muted">Core mission</p>
          <h2 id="home-core-heading">{core ? `Check in ${numbers.format(core.target)} times this week` : "Your weekly check-ins"}</h2>
          <ul className="home-days" aria-label="Check-ins by day, Monday to Sunday">
            {weekdays.map((day, index) => <li key={day} data-attended={core?.days[index] || false}
              aria-label={`${day}: ${core ? (core.days[index] ? "check-in recorded" : "no check-in recorded") : "attendance unavailable"}`}>
              <span aria-hidden="true">{day.slice(0, 1)}</span>
            </li>)}
          </ul>
        </div>
      </TiltCard>

      <section aria-labelledby="home-bonus-heading" className="home-bonus">
        <div className="home-section-heading"><h2 id="home-bonus-heading">Bonus missions</h2><Link href="/missions">See all</Link></div>
        {missions.length === 0 ? <div className="home-card home-empty"><p className="home-muted">Missions included in your membership will appear here.</p></div> : (
          <ul className="home-missions">
            {missions.map((mission) => <li key={mission.kind}>
              <Link className="home-mission" href="/missions">
                <span className="home-mission-icon" data-kind={mission.kind}>
                  {mission.kind === "recovery" ? <Droplet size={20} aria-hidden="true" /> : <UserRoundCheck size={20} aria-hidden="true" />}
                </span>
                <span className="home-mission-copy">
                  <span>{mission.kind === "recovery" ? "Try the recovery room" : "Book a 1:1 coaching session"}</span>
                  <span className="home-muted">{mission.kind === "recovery" ? "Detected automatically" : "Points land once you attend"}</span>
                </span>
                <span className="home-mission-points">+{numbers.format(mission.points)}</span>
              </Link>
            </li>)}
          </ul>
        )}
      </section>
    </div>
  );
}
