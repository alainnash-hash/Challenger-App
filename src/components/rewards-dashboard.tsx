import Link from "next/link";
import type { ReactNode } from "react";
import { rewardsDashboardSchema } from "@/lib/domain/rewards";
import { RetryButton } from "./retry-button";

const numbers = new Intl.NumberFormat("en-AU");

// The Rewards tab, kept simple for the season (Nash, 7 Dec, for the client: "change
// it to like a progress bar but remove the 4 and 8 weeks reward. and lets just show
// the how to get the singlet and the goodies"): the balance, then the singlet and the
// goodies (children: PrizesView). The streak track, the points shop and the gym goal's
// reward are off this tab for now (Nash, 7 Dec: "the free recovery session isnt part of
// the rewards mentioned in the pdf ... just a progress bar towards the final one").
export function RewardsDashboard({ data, state = "empty", children }: { data?: unknown; state?: "empty" | "loading" | "error"; children?: ReactNode }) {
  const parsed = data == null ? null : rewardsDashboardSchema.safeParse(data);
  const unavailable = state === "error" || (parsed !== null && !parsed.success);
  const rewards = state === "loading" || unavailable ? null : parsed?.data;
  const season = rewards?.pointsScope === "season";

  return (
    <div className="rewards-dashboard" aria-busy={state === "loading"}>
      <header className="rewards-heading">
        {/* The nav bar already says where you are (Nash, 4 Dec): the title is for screen readers only. */}
        <h1 className="sr-only">Rewards</h1>
        <p className="rewards-balance" aria-label={rewards ? `${numbers.format(rewards.points)} ${season ? "season points" : "points"}` : "Points unavailable"}>
          <span aria-hidden="true" className="rewards-balance-dot" />
          <span aria-hidden="true">{rewards ? `${numbers.format(rewards.points)} ${season ? "season pts" : "pts"}` : "— pts"}</span>
        </p>
      </header>

      {!rewards && <div className="missions-access">
        {unavailable ? <p role="alert">We couldn’t load your rewards. Please try again.</p>
          : state === "loading" ? <p role="status">Loading your rewards…</p>
          : <p>Your points and rewards will appear once your gym membership is linked.</p>}
        {unavailable ? <RetryButton /> : <Link href="/account" prefetch={false}>Open your account</Link>}
      </div>}

      {rewards && children}
    </div>
  );
}
