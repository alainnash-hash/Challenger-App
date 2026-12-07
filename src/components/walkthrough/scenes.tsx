"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { Backpack, Check, Crown, Droplet, Dumbbell, HeartPulse, Plane, Share2, Shirt, Trophy, UserRoundCheck } from "lucide-react";
import Image from "next/image";
import { POINT_RULES, SAMPLE_BOARD, SLOW, type SceneId } from "@/lib/domain/walkthrough";
import { UnderwaterLogo } from "../underwater-logo";

// What each scene of the "How to start" walkthrough shows. Every picture is drawn with the app's own
// classes (the season card, the check-in ring, the holiday pass, the podium), so it follows the real
// screens when their look changes. It is all sample data and decoration: nothing here can be tapped,
// and the captions carry the words. Animations only ever start from a hidden state, so with motion
// off (or the stepper) each scene simply shows how it ends.
const delay = (ms: number): CSSProperties => ({ "--d": `${Math.round(ms * SLOW)}ms` }) as CSSProperties;

// animate: false for the stepper (reduced motion): everything shows as it ends.
export function Scene({ id, animate }: { id: SceneId; animate: boolean }) {
  switch (id) {
    case "season": return <SeasonScene />;
    case "checkin": return <CheckinScene />;
    case "goals": return <GoalsScene />;
    case "points": return <PointsScene />;
    case "challenge": return <ChallengeScene />;
    case "holiday": return <HolidayScene animate={animate} />;
    case "board": return <BoardScene />;
    case "share": return <ShareScene />;
  }
}

const weeks = ["7 Dec", "14 Dec", "21 Dec", "28 Dec", "4 Jan", "11 Jan"];

function SeasonScene() {
  return (
    <div className="wt-scene" aria-hidden="true">
      <div className="season-card wt-season-card" style={delay(0)}>
        <UnderwaterLogo className="season-water" logo={false} />
        <p className="season-label">Summer season · Week 1 of 6</p>
        <h2>Summer Survivor</h2>
        <p className="season-copy">Your check-ins and missions count automatically.</p>
        <div className="season-progress">
          <p><strong>4 of 20 sessions</strong><span>16 sessions to your AHP Survivor singlet</span></p>
          <div className="season-bar"><div style={{ width: "20%" }} /></div>
        </div>
      </div>
      <ol className="wt-weeks" style={delay(500)}>
        {weeks.map((start, index) => (
          <li key={start} style={delay(900 + index * 380)}>
            <b>W{index + 1}</b><span>{start}</span>
          </li>
        ))}
      </ol>
      <p className="wt-weeks-end" style={delay(3400)}>Ends Sun 17 Jan</p>
    </div>
  );
}

const days = ["M", "T", "W", "T", "F", "S", "S"];
const attended = [true, false, true, false, true, false, false];

function CheckinScene() {
  const circumference = 2 * Math.PI * 34;
  return (
    <div className="wt-scene" aria-hidden="true">
      <div className="home-card home-core wt-checkin" style={delay(0)}>
        <svg className="home-core-ring" width="84" height="84" viewBox="0 0 84 84">
          <circle cx="42" cy="42" r="34" fill="none" stroke="var(--border)" strokeWidth="10" />
          <circle cx="42" cy="42" r="34" fill="none" stroke="var(--primary)" strokeWidth="10" strokeLinecap="round"
            strokeDasharray={`${circumference} ${circumference}`} transform="rotate(-90 42 42)" />
          <text x="42" y="48" textAnchor="middle">3/3</text>
        </svg>
        <div className="home-core-copy">
          <p className="home-muted">Core mission</p>
          <h2>Check in 3 times this week</h2>
          <ul className="home-days">
            {days.map((day, index) => <li key={index} data-attended={attended[index]} style={delay(700 + index * 450)}><span>{day}</span></li>)}
          </ul>
        </div>
      </div>
      <ul className="wt-visits">
        <li style={delay(1000)}><span className="wt-visit-icon"><Check size={16} /></span><span>Gym visit<small>Counted automatically</small></span></li>
        <li style={delay(1900)}><span className="wt-visit-icon"><Check size={16} /></span><span>Recovery visit<small>Counted automatically</small></span></li>
        <li style={delay(2800)}><span className="wt-visit-icon"><Check size={16} /></span><span>Gym visit<small>Counted automatically</small></span></li>
      </ul>
    </div>
  );
}

// The singlet is the prize people are here for, so it leads this scene (Nash, 7 Dec: "emphasis on winning
// singlet with photo of actual thing"). The photo is the one on the Prizes page; until it is there (or if it
// can't load) the shirt icon stands in, so nothing ever shows as a broken picture.
const SINGLET_PHOTO = "/prizes/singlet.webp";

function SingletHero() {
  const [missing, setMissing] = useState(false);
  return (
    <div className="wt-hero" style={delay(0)}>
      {missing
        ? <span className="wt-hero-fallback"><Shirt size={72} strokeWidth={1.5} /></span>
        // Already optimised when it was added, so it is served as it is. The scene is hidden from screen readers; the caption names the prize.
        : <Image className="wt-hero-photo" src={SINGLET_PHOTO} alt="" fill sizes="(max-width: 480px) 92vw, 440px" unoptimized priority onError={() => setMissing(true)} />}
      <span className="wt-hero-badge" style={delay(3800)}><Shirt size={18} />AHP Survivor singlet</span>
    </div>
  );
}

function GoalsScene() {
  return (
    <div className="wt-scene wt-singlet" aria-hidden="true">
      <SingletHero />
      <div className="home-card wt-goals" style={delay(900)}>
        <div className="wt-goal">
          <p><span>Sessions</span><strong>20 / 20</strong></p>
          <div className="wt-bar"><div style={delay(1500)} /></div>
        </div>
        <p className="wt-and" style={delay(1900)}>AND</p>
        <div className="wt-goal">
          <p><span>Points</span><strong>600 / 600</strong></p>
          <div className="wt-bar"><div style={delay(2500)} /></div>
        </div>
        <p className="wt-earn" style={delay(3900)}><Check size={16} />Earned</p>
      </div>
    </div>
  );
}

// How the 600 points come in: one row per way to earn, sliding in one after another, the same icons as the
// bonus missions on Home.
const pointIcons = { gym: Dumbbell, recovery: Droplet, coaching: UserRoundCheck, checkup: HeartPulse, challenge: Trophy, share: Share2 } as const;

function PointsScene() {
  return (
    <div className="wt-scene" aria-hidden="true">
      <ul className="wt-earn-list">
        {POINT_RULES.map((rule, index) => {
          const Icon = pointIcons[rule.id];
          return (
            <li key={rule.id} style={delay(300 + index * 600)}>
              <span className="wt-visit-icon"><Icon size={16} /></span>
              <span>{rule.label}<small>{rule.rule}</small></span>
              <b>+{rule.points}</b>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// Week 1 takes whole minutes and seconds, like the real form.
const benchmark = { minutes: "3", seconds: "42" };

function ChallengeScene() {
  return (
    <div className="wt-scene" aria-hidden="true">
      <ol className="wt-challenge-weeks" style={delay(0)}>
        {[1, 2, 3, 4, 5, 6].map((week) => <li key={week} data-now={week === 1 || undefined}>W{week}</li>)}
      </ol>
      <div className="home-card wt-challenge" style={delay(300)}>
        <p className="wt-eyebrow wt-eyebrow-row"><span>Week 1 challenge · Enter your time</span><span>+50</span></p>
        <h2>Summer Benchmark</h2>
        <p className="home-muted">Enter your 1,000 m row time.</p>
        <div className="wt-time-row">
          <div className="wt-time-field">
            <span className="wt-time-label">Minutes</span>
            <span className="wt-time-value" style={{ "--n": benchmark.minutes.length, ...delay(1000) } as CSSProperties}>{benchmark.minutes}</span>
          </div>
          <div className="wt-time-field">
            <span className="wt-time-label">Seconds</span>
            <span className="wt-time-value" style={{ "--n": benchmark.seconds.length, ...delay(1600) } as CSSProperties}>{benchmark.seconds}</span>
          </div>
        </div>
        <div className="wt-save" style={delay(2700)}>Save my time</div>
        <p className="wt-time-done" style={delay(3300)}>Your time: {benchmark.minutes}:{benchmark.seconds}</p>
      </div>
      <p className="wt-points-chip" style={delay(3700)}><Check size={18} />+50 points</p>
    </div>
  );
}

// Counts up to 20:00 like the real timer (faster), then rests there.
function useCountUp(ms: number, to: number, from: number, animate: boolean) {
  const [value, setValue] = useState(animate ? 0 : to);
  useEffect(() => {
    // Motion off (the stepper): the timer is already at its end.
    if (!animate) return;
    const start = performance.now() + from;
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min(Math.max((now - start) / ms, 0), 1);
      setValue(Math.round(progress * to));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [ms, to, from, animate]);
  return value;
}

function HolidayScene({ animate }: { animate: boolean }) {
  const seconds = useCountUp(2600 * SLOW, 20 * 60, 2300 * SLOW, animate);
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <div className="wt-scene" aria-hidden="true">
      <div className="wt-holiday-switch holiday-switch" data-on style={delay(0)}>
        <span className="holiday-switch-label">Holiday mode, on</span>
        <span className="holiday-switch-thumb wt-thumb" style={delay(500)}><Plane size={18} /></span>
      </div>
      <section className="holiday-pass wt-pass" style={delay(1400)}>
        <div className="holiday-pass-top">
          <p className="holiday-pass-kicker">Holiday pass</p>
          <p className="holiday-pass-route"><span>AHP<small>Gym</small></span><Plane size={22} /><span>AWAY<small>Anywhere</small></span></p>
          <p className="holiday-pass-dates">Mon, 14 Dec – Sun, 20 Dec</p>
        </div>
        <div className="holiday-pass-tear" />
        <div className="holiday-pass-stub">
          <div className="holiday-pass-stamps">
            <span data-done><Check size={16} /></span><span>2</span><span>3</span>
          </div>
          <div className="holiday-timer">
            <div className="holiday-timer-top"><span>Run</span><time>{clock}</time></div>
            <div className="holiday-timer-bar"><div className="wt-timer-fill" style={delay(2300)} /></div>
            <p className="holiday-pass-hint">It counts once you’ve kept going for 20 minutes.</p>
          </div>
        </div>
      </section>
    </div>
  );
}

function BoardScene() {
  const [first, second, third] = SAMPLE_BOARD;
  const order = [second, first, third];
  return (
    <div className="wt-scene wt-board" aria-hidden="true">
      <ol className="board-podium">
        {order.map((row) => (
          <li key={row.rank} data-step={row.rank} style={{ order: [1, 0, 2][row.rank - 1], ...delay(300 + (3 - row.rank) * 420) } as CSSProperties}>
            {row.rank === 1 && <Crown className="board-podium-crown" size={30} />}
            <span className="board-podium-avatar">{row.initial}</span>
            <span className="board-podium-name">{row.name}</span>
            <span className="board-podium-sessions">{row.sessions} sessions</span>
            <span className="board-podium-step"><span>{row.rank}</span></span>
          </li>
        ))}
      </ol>
      <ol className="board-list wt-board-list">
        {SAMPLE_BOARD.slice(3).map((row, index) => (
          <li key={row.rank} style={delay(1900 + index * 250)}>
            <span className="board-rank">{row.rank}</span>
            <span className="community-avatar">{row.initial}</span>
            <span className="board-name">{row.name}</span>
            <span className="board-sessions">{row.sessions}<small> sessions</small></span>
          </li>
        ))}
      </ol>
      <div className="wt-prize" style={delay(2700)}>
        <span className="wt-prize-icon"><Backpack size={26} /></span>
        <span><strong>Top 5 win an AHP duffle bag</strong><small><Trophy size={13} /> At the end of the season</small></span>
      </div>
    </div>
  );
}

function ShareScene() {
  return (
    <div className="wt-scene wt-share" aria-hidden="true">
      <div className="wt-story" style={delay(0)}>
        <p className="wt-story-top">My week</p>
        <p className="wt-story-number">4</p>
        <p className="wt-story-label">sessions this week</p>
        <p className="wt-story-foot">Summer Survivor · Week 3 of 6</p>
        <span className="wt-sticker" data-n="1" style={delay(1200)}>@assethp</span>
        <span className="wt-sticker" data-n="2" style={delay(1900)}>#summersurvivor</span>
      </div>
    </div>
  );
}
