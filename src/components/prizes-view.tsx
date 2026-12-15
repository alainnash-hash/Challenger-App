import Image from "next/image";
import Link from "next/link";
import { missionProgressRatio, type HomeDashboardData } from "@/lib/domain/home";
import { goalText } from "@/lib/domain/season-goal";
import { singletReached } from "@/lib/domain/singlet";
import type { PrizeFacts } from "@/lib/member/prizes.server";
import { SingletLock } from "./singlet-lock";
import { SingletPanel } from "./singlet-panel";
import { HowItWorksButton } from "./walkthrough/start-here";

type Season = NonNullable<HomeDashboardData["season"]>;
// The member's place on the season board: opted in or not, and their rank (null: no points yet).
export type BoardPlace = { optedIn: boolean; rank: number | null };
const numbers = new Intl.NumberFormat("en-AU");
const lastDay = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const places = ["1st", "2nd", "3rd"];
const ordinal = (n: number) => {
  const tens = n % 100, ones = n % 10;
  return `${n}${tens >= 11 && tens <= 13 ? "th" : ones === 1 ? "st" : ones === 2 ? "nd" : ones === 3 ? "rd" : "th"}`;
};

// The Rewards tab for the season (Nash, 7 Dec, for the client: "lets just show the how
// to get the singlet and the goodies"): progress to the singlet with how to earn it, then
// the top-5 goodies and where the member stands. Every number is the season's or the
// gym's own; nothing is invented here.
export function PrizesView({ season, facts, place = null }: { season: Season; facts: PrizeFacts; place?: BoardPlace | null }) {
  const targetPoints = season.targetPoints ?? 0;
  const points = typeof season.points === "number" ? Math.max(season.points, 0) : null;
  const ends = season.endsOn ? lastDay.format(new Date(`${season.endsOn}T00:00:00Z`)) : null;
  const reached = singletReached(season);
  const challenge = season.mission?.place === "challenge" ? season.mission.points : null;

  return (
    <div className="prizes">
      <section className="prizes-card" aria-labelledby="prizes-singlet">
        {/* Nash's photo (public/prizes/singlet.webp); the 4:5 frame crops any replacement to fit. */}
        <Image className="prizes-singlet-photo" src="/prizes/singlet.webp" alt="AHP Survivor singlet" width={752} height={940} sizes="(max-width: 520px) 60vw, 280px" priority />
        <h2 id="prizes-singlet">{season.reward ? `The ${season.reward}` : "The Survivor reward"}</h2>
        {!season.coach && <p className="prizes-muted">Hit {goalText(season)}{ends ? ` by ${ends}` : " by the end of the season"}. Everyone who makes it gets one.</p>}
        {/* A coach picks a size with no target to hit (Nash, 8 Dec: "just let them pick"). */}
        {season.joined && !season.coach && <div className="prizes-bars">
          <p><strong>{numbers.format(season.sessions)} of {numbers.format(season.target)} sessions</strong></p>
          <div className="season-bar" role="progressbar" aria-label="Your sessions" aria-valuemin={0} aria-valuemax={season.target}
            aria-valuenow={Math.min(season.sessions, season.target)} aria-valuetext={`${season.sessions} of ${season.target} sessions`}>
            <div style={{ width: `${missionProgressRatio(season.sessions, season.target) * 100}%` }} />
          </div>
          {targetPoints > 0 && points !== null && <>
            <p><strong>{numbers.format(points)} of {numbers.format(targetPoints)} points</strong></p>
            <div className="season-bar" role="progressbar" aria-label="Your points" aria-valuemin={0} aria-valuemax={targetPoints}
              aria-valuenow={Math.min(points, targetPoints)} aria-valuetext={`${points} of ${targetPoints} points`}>
              <div style={{ width: `${missionProgressRatio(points, targetPoints) * 100}%` }} />
            </div>
          </>}
        </div>}
        {/* The reveal at the target; the size itself is the pre-order below, open to anyone who has joined. */}
        {reached && !season.coach && <SingletPanel season={season.name} target={season.target} endsOn={season.endsOn} running={season.running} singletSize={season.singletSize ?? null} pick={false} />}
        <SingletLock season={season} />

        <h3 className="prizes-subheading">How to earn it</h3>
        <ul className="prizes-earn">
          {facts.visitPoints !== null && <li><strong>Visits</strong><span>+{numbers.format(facts.visitPoints)} each day you check in{facts.recoveryPoints ? `, +${numbers.format(facts.recoveryPoints)} more on a recovery day` : ""}.</span></li>}
          <li><strong>Weekly challenge</strong><span>{challenge !== null ? `+${numbers.format(challenge)}` : "Points"} for each week’s challenge, on <Link href="/missions">Missions</Link>.</span></li>
          <li><strong>Bonus missions</strong><span>Coaching and more, picked up automatically.</span></li>
          {facts.referralPoints ? <li><strong>Bring a friend</strong><span>+{numbers.format(facts.referralPoints)} each time a friend you bring trains with us. Add them below.</span></li> : null}
          {facts.comebackPoints && facts.comebackDays ? <li><strong>Welcome back</strong><span>+{numbers.format(facts.comebackPoints)} for your first visit after {facts.comebackDays}+ days away.</span></li> : null}
          {season.share && <li><strong>Sharing</strong><span>+{numbers.format(season.share.points)} a week for a story tagging @assethp.</span></li>}
          {facts.weeklyBonus.length > 0 && <li><strong>Top 3 each week</strong><span>{facts.weeklyBonus.map((bonus, index) => `${places[index]} +${numbers.format(bonus)}`).join(", ")} bonus points.</span></li>}
        </ul>
        <HowItWorksButton />
      </section>

      {facts.prizeText && (
        <section className="prizes-card" aria-labelledby="prizes-goodies">
          <h2 id="prizes-goodies">The goodies</h2>
          <p className="prizes-muted">{facts.prizeText}</p>
          {season.coach ? <p className="prizes-muted">Staff don’t rank for the goodies.</p>
            : place?.optedIn && place.rank !== null
            ? <p className="prizes-place">{place.rank <= 5 ? `You’re in the top 5 right now: ${ordinal(place.rank)}.` : `You’re ${ordinal(place.rank)} on the board right now.`} <Link href="/community?tab=board">See the board</Link></p>
            : place?.optedIn
              ? <p className="prizes-muted">Earn points to get on the <Link href="/community?tab=board">board</Link>.</p>
              : place ? <Link className="survivor-button prizes-show-me" href="/community?tab=board">Show me on the board to compete</Link>
              : <p className="prizes-muted">Ranked by points on the <Link href="/community?tab=board">board</Link>.</p>}
        </section>
      )}

    </div>
  );
}
