import Link from "next/link";
import { Droplet, ShieldCheck, Target, UserRoundCheck } from "lucide-react";
import { RecipeHomeCard } from "./recipes/recipe-home-card";
import { HolidayPass } from "./holiday-pass";
import { HolidayThemeSync } from "./holiday-theme";
import { SeasonCard } from "./season-card";
import { StartHereCard } from "./walkthrough/start-here";
import { TiltCard } from "./tilt-card";
import { WeeklyRecap } from "./weekly-recap";
import { latestRecipe } from "@/lib/domain/recipes";
import { recipes } from "@/content/recipes";
import { eligibleHomeMissions, homeDashboardSchema, missionProgressRatio } from "@/lib/domain/home";

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const numbers = new Intl.NumberFormat("en-AU");
const pointsDate = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
const weeksAgo = (weeks: number) => (weeks === 1 ? "Last week" : `${weeks} weeks ago`);
const historyLabels = { completed: "core mission met", protected: "protected (holiday or streak saver)", missed: "core mission not met" };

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
  const latest = latestRecipe(recipes);
  const season = progress?.season;
  const holiday = season?.running && season.joined && !season.lapsed ? season.holiday : undefined;

  return (
    <div className="home-dashboard" aria-busy={state === "loading"}>
      <header className="page-heading">
        <h1>{progress?.displayName ? `Hi, ${progress.displayName}` : "Home"}</h1>
      </header>

      {!progress && (
        <section className="home-intro" aria-labelledby="home-intro-heading">
          <h2 id="home-intro-heading">Your progress, in one place</h2>
          {unavailable ? <p role="alert">We couldn’t load your progress. Please try again.</p>
            : state === "loading" ? <p role="status">Loading your progress…</p>
            : <p>Link your gym membership to see your check-ins, streak and points. Your past visits count towards your streak too.</p>}
          <Link href="/account" prefetch={false}>Open your account</Link>
        </section>
      )}

      {/* The walkthrough, until it has been watched once or put away (it lives on You afterwards). */}
      {progress && <StartHereCard />}

      {progress?.season && <SeasonCard season={progress.season} />}
      {/* Holiday mode lives here, under the season it belongs to (Nash, 4 Dec: "it changes settings"). */}
      {holiday ? <HolidayPass holiday={holiday} /> : state !== "error" && state !== "loading" && <HolidayThemeSync until={null} />}
      {progress?.recap && <WeeklyRecap recap={progress.recap} />}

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
        {progress?.pointsFrom && <p className="home-muted home-points-note">Points count from {pointsDate.format(new Date(`${progress.pointsFrom}T00:00:00Z`))}. Your streak includes earlier visits.</p>}
        {progress && progress.history.length > 0 ? (
          <ol className="home-history" aria-label="Recent weekly streak history">
            {progress.history.map((status, index) => <li key={index} data-status={status} aria-label={`${weeksAgo(progress.history.length - index)}: ${historyLabels[status]}`} />)}
          </ol>
        ) : progress && <p className="home-muted">Your weekly streak history will appear here.</p>}
        {progress && <p className="home-savers">{`Savers: ${numbers.format(progress.savers)}`}</p>}
        {progress?.savedLastWeek && (
          <div className="home-streak-note home-saver-note" role="status"><ShieldCheck size={20} aria-hidden="true" /><p>We used a streak saver for last week</p></div>
        )}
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

      {latest && <RecipeHomeCard recipe={latest} />}

      <section aria-labelledby="home-bonus-heading" className="home-bonus">
        <div className="home-section-heading"><h2 id="home-bonus-heading">Bonus missions</h2><Link href="/missions">See all</Link></div>
        {missions.length === 0 ? <div className="home-card home-empty"><p className="home-muted">{progress ? "New missions are on the way." : "Missions included in your membership will appear here."}</p></div> : (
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
