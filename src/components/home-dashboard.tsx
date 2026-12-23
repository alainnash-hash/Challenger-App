import Link from "next/link";
import type { ReactNode } from "react";
import { Flame, Shield, ShieldCheck } from "lucide-react";
import { BonusMissionCard } from "./bonus-mission-card";
import { RecipeHomeCard } from "./recipes/recipe-home-card";
import { RetryButton } from "./retry-button";
import { HolidayPass } from "./holiday-pass";
import { HolidayThemeSync } from "./holiday-theme";
import { SeasonCard } from "./season-card";
import { StartHereCard } from "./walkthrough/start-here";
import { JoinPrompt } from "./join-prompt";
import { TiltCard } from "./tilt-card";
import { WeeklyRecap } from "./weekly-recap";
import { latestRecipe } from "@/lib/domain/recipes";
import { recipes } from "@/content/recipes";
import { eligibleHomeMissions, homeDashboardSchema, missionProgressRatio } from "@/lib/domain/home";

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const numbers = new Intl.NumberFormat("en-AU");
// The fire's colour climbs with the streak, at the streak badge steps (4, 8, 12 weeks): none, warm, hot, hotter, blue.
export const streakHeat = (weeks: number) => (weeks >= 12 ? "blue" : weeks >= 8 ? "hotter" : weeks >= 4 ? "hot" : weeks >= 1 ? "warm" : "cold");
const weeksAgo = (weeks: number) => (weeks === 1 ? "Last week" : `${weeks} weeks ago`);
const historyWeeks = 8; // summariseWeeks sends at most 8 finished weeks
const historyLabels ={ completed: "core mission met", protected: "protected (holiday or streak saver)", missed: "core mission not met" };

// Connect data only after a server adapter verifies an active linked member.
export function HomeDashboard({ data, state = "empty", top, recovery }: {
  data?: unknown;
  state?: "empty" | "loading" | "error";
  // Shown right under the greeting (the "New badge" card).
  top?: ReactNode;
  // "I used the recovery room today" (recovery-log.tsx), for a member whose plan has the Recovery Room.
  recovery?: ReactNode;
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
            : <p>Link your gym membership to see your check-ins, streak and points.</p>}
          {unavailable ? <RetryButton /> : <Link href="/account" prefetch={false}>Open your account</Link>}
        </section>
      )}

      {/* The walkthrough, until it has been watched once or put away (it lives on You afterwards). */}
      {progress && top}
      {progress && <StartHereCard />}

      {progress?.season && <SeasonCard season={progress.season} />}
      {/* Asks a member who hasn't joined yet, once the walkthrough has had its turn (Nash, 10 Dec). */}
      {progress?.season && <JoinPrompt season={progress.season} />}
      {/* Holiday mode lives here, under the season it belongs to (Nash, 4 Dec: "it changes settings"). */}
      {holiday ? <HolidayPass holiday={holiday} /> : state !== "error" && state !== "loading" && <HolidayThemeSync until={null} />}
      {progress?.recap && <WeeklyRecap recap={progress.recap} />}

      <TiltCard still={!progress} className="home-card home-progress" aria-labelledby="home-progress-heading">
        <h2 id="home-progress-heading" className="sr-only">Your progress</h2>
        {/* A tap opens where the streak rewards and points live (Nash, 7 Dec: no dead clicks). */}
        {progress && <Link className="card-hit" href="/rewards" aria-label="Open Rewards: your streak rewards and points" />}
        <dl className="home-stats">
          <div>
            {/* Nash, 8 Dec: "just add a fire before the number that changes color instead of adding descriptions". */}
            <dt className="sr-only">Weekly streak</dt>
            <dd className="home-streak">
              <Flame className="home-streak-fire" data-heat={progress ? streakHeat(progress.weeklyStreak) : "cold"} size={30} aria-hidden="true" />
              <span className="home-streak-number" role="img" data-empty={progress ? undefined : ""} aria-label={progress ? `${progress.weeklyStreak}-week streak` : "Weekly streak unavailable"}>{progress ? numbers.format(progress.weeklyStreak) : "—"}</span>
            </dd>
          </div>
          <div className="home-points">
            {/* Nash, 23 Dec: in a season, the season total (the Survivor bar's), and it says so. */}
            <dt>{progress?.pointsScope === "season" ? "Season points" : "Points"}</dt>
            <dd aria-label={progress ? undefined : "Points unavailable"}>{progress ? numbers.format(progress.points) : "—"}</dd>
          </div>
        </dl>
        {/* Always 8 bars: weeks with no history yet stay empty, so a new member's card isn't bare (Nash, 8 Dec). */}
        {progress && (
          <ol className="home-history" aria-label="Recent weekly streak history">
            {Array.from({ length: Math.max(0, historyWeeks - progress.history.length) }, (_, index) => <li key={`empty-${index}`} aria-hidden="true" />)}
            {progress.history.map((status, index) => <li key={index} data-status={status} aria-label={`${weeksAgo(progress.history.length - index)}: ${historyLabels[status]}`} />)}
          </ol>
        )}
        {progress && <p className="home-savers"><Shield size={16} aria-hidden="true" /><span role="img" aria-label={`${progress.savers} streak savers`}>{numbers.format(progress.savers)}</span></p>}
        {progress?.savedLastWeek && (
          <div className="home-streak-note home-saver-note" role="status"><ShieldCheck size={20} aria-hidden="true" /><p>We used a streak saver for last week</p></div>
        )}
      </TiltCard>

      <TiltCard max={4} still={!core} className="home-card home-core" aria-labelledby="home-core-heading">
        {core && <Link className="card-hit" href="/missions" aria-label="Open Missions: this week’s check-ins" />}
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

      {recovery}

      {latest && <RecipeHomeCard recipe={latest} />}

      <section aria-labelledby="home-bonus-heading" className="home-bonus">
        <div className="home-section-heading"><h2 id="home-bonus-heading">Bonus missions</h2><Link href="/missions">See all</Link></div>
        {missions.length === 0 ? <div className="home-card home-empty"><p className="home-muted">{progress ? "New missions are on the way." : "Missions included in your membership will appear here."}</p></div> : (
          <ul className="home-missions">
            {missions.map((mission) => <li key={mission.kind}><BonusMissionCard mission={mission} look="home" /></li>)}
          </ul>
        )}
      </section>
    </div>
  );
}
