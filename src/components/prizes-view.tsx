import Image from "next/image";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { missionProgressRatio, type HomeDashboardData } from "@/lib/domain/home";
import { goalText } from "@/lib/domain/season-goal";
import { singletReached } from "@/lib/domain/singlet";
import type { PrizeFacts } from "@/lib/member/prizes.server";
import { SingletPanel } from "./singlet-panel";
import { HowItWorksButton } from "./walkthrough/start-here";

type Season = NonNullable<HomeDashboardData["season"]>;
const numbers = new Intl.NumberFormat("en-AU");
const lastDay = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const places = ["1st", "2nd", "3rd"];

// Where the Summer Survivor card leads (Nash, 7 Dec: "when we click the summer
// survivor card it directs us on the prizes like the singlet and how to win
// them"). Every number is the season's or the gym's own; nothing is invented here.
export function PrizesView({ season, facts }: { season: Season; facts: PrizeFacts }) {
  const targetPoints = season.targetPoints ?? 0;
  const points = typeof season.points === "number" ? Math.max(season.points, 0) : null;
  const ends = season.endsOn ? lastDay.format(new Date(`${season.endsOn}T00:00:00Z`)) : null;
  const reached = singletReached(season);
  const challenge = season.mission?.place === "challenge" ? season.mission.points : null;

  return (
    <div className="prizes">
      <Link className="recipe-back" href="/"><ChevronLeft size={18} aria-hidden="true" />Home</Link>
      <header className="prizes-header">
        <p className="season-label">{season.label}</p>
        <h1>Prizes and how to win</h1>
      </header>

      <section className="prizes-card" aria-labelledby="prizes-singlet">
        {/* Nash's photo replaces public/prizes/singlet.webp (a stand-in until it arrives); the 4:5 frame crops any photo to fit. */}
        <Image className="prizes-singlet-photo" src="/prizes/singlet.webp" alt="AHP Survivor singlet" width={800} height={1000} sizes="(max-width: 520px) 60vw, 280px" priority />
        <h2 id="prizes-singlet">{season.reward ? `The ${season.reward}` : "The Survivor reward"}</h2>
        <p className="prizes-muted">Hit {goalText(season)}{ends ? ` by ${ends}` : " by the end of the season"}. Everyone who makes it gets one.</p>
        {season.joined && <div className="prizes-bars">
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
        {!season.joined && <p className="prizes-muted">Join Summer Survivor on Home to start counting.</p>}
        {reached && <SingletPanel season={season.name} target={season.target} endsOn={season.endsOn} running={season.running} singletSize={season.singletSize ?? null} />}
      </section>

      {facts.prizeText && (
        <section className="prizes-card" aria-labelledby="prizes-top5">
          <h2 id="prizes-top5">Top 5 at the end</h2>
          <p className="prizes-muted">{facts.prizeText}</p>
          <p className="prizes-muted">Ranked by points on the <Link href="/community">board</Link>.</p>
        </section>
      )}

      {facts.weeklyBonus.length > 0 && (
        <section className="prizes-card" aria-labelledby="prizes-weekly">
          <h2 id="prizes-weekly">Top 3 every week</h2>
          <ul className="prizes-places">
            {facts.weeklyBonus.map((bonus, index) => <li key={index}><span>{places[index]}</span><strong>+{numbers.format(bonus)} points</strong></li>)}
          </ul>
          <p className="prizes-muted">The week’s board points decide it. Bonus points are added after the week ends.</p>
        </section>
      )}

      <section className="prizes-card" aria-labelledby="prizes-earn">
        <h2 id="prizes-earn">How you earn points</h2>
        <ul className="prizes-earn">
          {facts.visitPoints !== null && <li><strong>Visits</strong><span>+{numbers.format(facts.visitPoints)} each day you check in{facts.recoveryPoints ? `, +${numbers.format(facts.recoveryPoints)} more on a recovery day` : ""}.</span></li>}
          <li><strong>Weekly challenge</strong><span>{challenge !== null ? `+${numbers.format(challenge)}` : "Points"} for each week’s challenge, on Missions.</span></li>
          <li><strong>Bonus missions</strong><span>Coaching and more, picked up automatically. See Missions.</span></li>
          {season.share && <li><strong>Sharing</strong><span>+{numbers.format(season.share.points)} a week for a story tagging @assethp.</span></li>}
        </ul>
        <HowItWorksButton />
      </section>

      <p className="prizes-note">The board counts your visit, challenge and sharing points. Private bonuses and clinic visits count only for you.</p>
    </div>
  );
}
