import Image from "next/image";
import Link from "next/link";
import { Check, Gift, Lock } from "lucide-react";

// How many placeholder cards fill the shop before real rewards are added.
const PLACEHOLDERS = 4;
import { STREAK_REWARD, milestoneStates, rewardsDashboardSchema, shopItemState, streakTrackRatio, weeksToNext, type RewardsDashboardData } from "@/lib/domain/rewards";
import { TiltCard } from "./tilt-card";

const numbers = new Intl.NumberFormat("en-AU");
const stateWords = { claimed: "claimed", ready: "ready to collect", next: "next", locked: "locked" } as const;

// Layout and copy from design/Rewards.dc.html. Redeeming is not built yet, so
// an item shows whether the balance covers it but offers no action.
export function RewardsDashboard({ data, state = "empty" }: { data?: unknown; state?: "empty" | "loading" | "error" }) {
  const parsed = data == null ? null : rewardsDashboardSchema.safeParse(data);
  const unavailable = state === "error" || (parsed !== null && !parsed.success);
  const rewards = state === "loading" || unavailable ? null : parsed?.data;

  return (
    <div className="rewards-dashboard" aria-busy={state === "loading"}>
      <header className="rewards-heading">
        {/* The nav bar already says where you are (Nash, 4 Dec): the title is for screen readers only. */}
        <h1 className="sr-only">Rewards</h1>
        <p className="rewards-balance" aria-label={rewards ? `${numbers.format(rewards.points)} points` : "Points unavailable"}>
          <span aria-hidden="true" className="rewards-balance-dot" />
          <span aria-hidden="true">{rewards ? `${numbers.format(rewards.points)} pts` : "— pts"}</span>
        </p>
      </header>

      {!rewards && <div className="missions-access">
        {unavailable ? <p role="alert">We couldn’t load your rewards. Please try again.</p>
          : state === "loading" ? <p role="status">Loading your rewards…</p>
          : <p>Your points and rewards will appear once your gym membership is linked.</p>}
        <Link href="/account" prefetch={false}>Open your account</Link>
      </div>}

      {rewards && rewards.ready.length > 0 && <ReadyToCollect ready={rewards.ready} />}
      <StreakRewards rewards={rewards ?? null} />

      <section className="rewards-shop" aria-labelledby="rewards-shop-heading">
        <h2 id="rewards-shop-heading">Points shop</h2>
        {rewards && rewards.shop.length > 0 ? (
          <ul className="rewards-grid">
            {rewards.shop.map((item) => {
              const { affordable, short } = shopItemState(rewards.points, item.cost);
              return (
                <li key={item.id} className="rewards-item">
                  <ItemVisual item={item} />
                  <h3>{item.name}</h3>
                  <p className="rewards-muted">{numbers.format(item.cost)} pts{affordable ? "" : ` · ${numbers.format(short)} to go`}</p>
                  <span className="rewards-cta" data-affordable={affordable}>{affordable ? "Enough points" : "Keep going"}</span>
                </li>
              );
            })}
          </ul>
        ) : (
          // Placeholders keep the shop's shape until staff add rewards. No names
          // or prices are invented; they are one item for screen readers.
          <ul className="rewards-grid" aria-label="Rewards you can spend points on will appear here.">
            {Array.from({ length: PLACEHOLDERS }, (_, index) => (
              <li key={index} className="rewards-item rewards-placeholder" aria-hidden="true">
                <span className="rewards-placeholder-tile"><Gift size={28} /></span>
                <h3>Reward coming soon</h3>
                <p className="rewards-muted">Points shown when added</p>
                <span className="rewards-cta">Soon</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

// Rewards earned and waiting at reception (Nash, 4 Dec: "show the app at
// reception; staff mark it given"). Staff tick it off in the dashboard, so
// each one is handed over once; then it leaves this list.
// A goal reward is written to sit in a sentence ("everyone wins a free recovery
// session"); as a list item it reads as a name: "Free recovery session".
const asName = (reward: string) => {
  const name = reward.replace(/^(a|an)\s+/i, "");
  return name.charAt(0).toUpperCase() + name.slice(1);
};

function ReadyToCollect({ ready }: { ready: RewardsDashboardData["ready"] }) {
  return (
    <section className="rewards-ready" aria-labelledby="rewards-ready-heading">
      <h2 id="rewards-ready-heading"><Gift size={20} aria-hidden="true" />Ready to collect</h2>
      <ul>
        {ready.map((item, index) => <li key={`${item.reward}-${index}`}><strong>{asName(item.reward)}</strong><span>{item.why}</span></li>)}
      </ul>
      <p>Show this screen at reception to collect.</p>
    </section>
  );
}

function StreakRewards({ rewards }: { rewards: RewardsDashboardData | null }) {
  const milestones = rewards?.milestones ?? [];
  if (!rewards || milestones.length === 0) {
    return (
      <section className="missions-card" aria-labelledby="rewards-streak-heading">
        <h2 id="rewards-streak-heading">Streak rewards</h2>
        <p className="missions-muted">Rewards you earn for keeping your weekly streak will appear here.</p>
      </section>
    );
  }
  const states = milestoneStates(milestones);
  const last = milestones.at(-1)!.weeks;
  const next = weeksToNext(rewards.weeklyStreak, milestones);
  const summary = `Week ${rewards.weeklyStreak} of ${last}: ` + milestones.map((m, i) => `${m.weeks}-week reward ${stateWords[states[i]!]}`).join(", ");

  return (
    <TiltCard still className="rewards-streak" aria-labelledby="rewards-streak-heading">
      <div className="rewards-streak-top">
        <h2 id="rewards-streak-heading"><span className="rewards-streak-number">{numbers.format(rewards.weeklyStreak)}</span> week streak</h2>
        <span className="rewards-badge">Guaranteed rewards</span>
      </div>
      <div className="rewards-track" role="img" aria-label={summary}>
        <div className="rewards-rail"><div style={{ width: `${streakTrackRatio(rewards.weeklyStreak, milestones) * 100}%` }} /></div>
        {milestones.map((milestone, index) => (
          <span key={milestone.weeks} className="rewards-stop" data-state={states[index]} style={{ left: `${(milestone.weeks / last) * 100}%` }}>
            {states[index] === "claimed" ? <Check size={15} strokeWidth={3} /> : states[index] === "next" || states[index] === "ready" ? <Gift size={14} /> : <Lock size={13} />}
          </span>
        ))}
      </div>
      <ol className="rewards-labels" aria-hidden="true">
        {milestones.map((milestone, index) => (
          <li key={milestone.weeks} data-state={states[index]} style={{ left: `${(milestone.weeks / last) * 100}%` }}>
            <strong>{milestone.weeks} wks</strong><span>{states[index] === "claimed" ? "Claimed" : states[index] === "ready" ? "Ready" : milestone.reward}</span>
          </li>
        ))}
      </ol>
      {next && (
        <div className="rewards-next">
          <span className="rewards-next-icon"><Gift size={24} aria-hidden="true" /></span>
          <p className="rewards-next-copy"><span className="rewards-muted">Next reward</span><strong>{next.reward === STREAK_REWARD ? `${next.at}-week streak` : next.reward}</strong></p>
          <p className="rewards-next-weeks"><strong>{numbers.format(next.weeks)}</strong><span className="rewards-muted">{next.weeks === 1 ? "week" : "weeks"}</span></p>
        </div>
      )}
    </TiltCard>
  );
}

function ItemVisual({ item }: { item: RewardsDashboardData["shop"][number] }) {
  if (item.look === "photo" && item.image) {
    return <Image className="rewards-photo" src={item.image} alt={item.alt ?? ""} width={480} height={320} unoptimized />;
  }
  if (item.look === "pass") {
    return (
      <div className="rewards-pass" aria-hidden="true">
        <span className="rewards-pass-main"><small>AHP · ADMIT ONE</small><b>GUEST</b><b>PASS</b></span>
        <span className="rewards-pass-stub">+1 FRIEND</span>
      </div>
    );
  }
  return (
    <div className="rewards-pt" aria-hidden="true">
      <b>1:1</b><small>PT SESSION</small><span>With a coach</span>
    </div>
  );
}
