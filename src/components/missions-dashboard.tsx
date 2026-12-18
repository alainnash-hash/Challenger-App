import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { BonusMissionCard } from "./bonus-mission-card";
import { BringAFriendMission } from "./bring-a-friend";
import { eligibleHomeMissions, missionProgressRatio } from "@/lib/domain/home";
import { progressText } from "@/lib/domain/season-goal";
import { missionsDashboardSchema, type MissionsDashboardData } from "@/lib/domain/missions";
import { MissionsTabs } from "./missions-tabs";
import { RetryButton } from "./retry-button";
import { SurvivorChallenges, SurvivorMissions } from "./survivor-missions";
import { CoachWorkouts } from "./coach-workouts";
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
      <p className="missions-season-count">{progressText(season)} · missions count toward it</p>
    </section>
  );
}

export function MissionsDashboard({ data, state = "empty", benchmarks = false, friendPoints = null }: {
  data?: unknown;
  state?: "empty" | "loading" | "error";
  // Benchmarks ships dark: the page says whether this member may see it (BENCHMARKS flag).
  benchmarks?: boolean;
  // Bring a friend (v2, Nash 17 Dec): the points a join earns while the card is on; null shows nothing.
  friendPoints?: number | null;
}) {
  const parsed = data == null ? null : missionsDashboardSchema.safeParse(data);
  const unavailable = state === "error" || (parsed !== null && !parsed.success);
  const progress = state === "loading" || unavailable ? null : parsed?.data;
  const core = progress?.core;
  const missions = progress ? eligibleHomeMissions(progress) : [];
  const season = progress?.season;
  // The full season block (with this week's challenge card) shows unless only the strip is needed.
  const survivor = season && (season.share || season.holiday || !season.joined);
  // One Summer Benchmark on Missions: the week-1 challenge card, which takes the row time. The rest live in the profile's
  // account page (Nash, 7 Dec: "just add the set other benchmarks in your profile"); the line sits under this week's card.
  const benchLink = progress && benchmarks ? <Link className="bm-more missions-bm-link" href="/account#bm-heading" prefetch={false}>
    Set your other benchmarks in your profile<ChevronRight size={18} aria-hidden="true" /></Link> : null;
  const underCard = !!(survivor && season.joined && !season.lapsed && season.mission);

  return (
    <div className="missions-dashboard" aria-busy={state === "loading"}>
      {/* The nav bar already says where you are (Nash, 4 Dec): the title is for screen readers only. */}
      <h1 className="sr-only">Missions</h1>
      {!progress && <div className="missions-access">
        {unavailable ? <p role="alert">We couldn’t load your missions. Please try again.</p>
          : state === "loading" ? <p role="status">Loading your missions…</p>
          : <p>Your missions and progress will appear once your gym membership is linked.</p>}
        {unavailable ? <RetryButton /> : <Link href="/account" prefetch={false}>Open your account</Link>}
      </div>}
      {season && (survivor ? <SurvivorMissions season={season} afterChallenge={underCard ? benchLink : null} /> : <SeasonStrip season={season} />)}
      {!underCard && benchLink}
      <MissionsTabs weekly={<>
        <CoachWorkouts workouts={progress?.workouts ?? []} paused={progress?.season?.holiday?.on ?? false} />
        <TiltCard max={4} still={!core} className="missions-core" aria-labelledby="missions-core-heading">
          {/* Your training week by week lives on You. */}
          {core && <Link className="card-hit" href="/you" aria-label="Open You: your weeks and training log" />}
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
            <ul className="missions-list">{missions.map((mission) => <li key={mission.kind}><BonusMissionCard mission={mission} look="missions" /></li>)}</ul>}
        </section>
        {progress && <BringAFriendMission points={friendPoints} />}
      </>} challenges={season && season.joined && !season.lapsed && season.challenges.length > 0
        ? <SurvivorChallenges season={season} retest={benchmarks} />
        : <div className="missions-card"><p className="missions-muted">{
          !progress ? "Your challenges will appear once your membership is linked."
            : season && !season.joined ? `Join ${season.name} to see the season’s challenges.`
            : season?.lapsed ? "Your membership isn’t current, so challenges are paused. Please see reception."
            : "Challenges will appear here when the next season starts."}</p></div>} />
    </div>
  );
}
