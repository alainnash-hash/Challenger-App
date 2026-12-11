import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { ProfileData } from "@/lib/domain/profile";
import { HowItWorksButton } from "../walkthrough/start-here";
import { RetryButton } from "../retry-button";
import { ProfileHeader, type MyProfile } from "./profile-header";
import { StreakCalendar } from "./streak-calendar";
import { TrainingLog } from "./training-log";
import { WeekRing } from "./week-ring";
import { WeeksChart } from "./weeks-chart";

// The member's own "You" screen: this week, the last 12 weeks, the streak
// calendar and the training log. Only their own data, with neutral words.
// badges: the Badges card, near the top (Nash, 7 Dec: out of "Account and membership"); the page loads it.
// profile: the member's face and display name with "Edit profile" (Nash, 7 Dec); without it, the plain heading.
export function YouProfile({ data, name, state = "empty", badges, profile }: { data?: ProfileData; name?: string; state?: "empty" | "error"; badges?: ReactNode; profile?: MyProfile | null }) {
  return (
    <div className="you">
      {profile ? <ProfileHeader profile={profile} /> : (
        <header className="page-heading">
          <h1>{name ? `You, ${name}` : "You"}</h1>
        </header>
      )}

      {badges}

      {!data ? (
        <section className="home-intro" aria-labelledby="you-intro-heading">
          <h2 id="you-intro-heading">Your training, at a glance</h2>
          {state === "error" ? <p role="alert">We couldn’t load your training. Please try again.</p>
            : <p>Link your gym membership to see your week, your last 12 weeks and your streak calendar.</p>}
          {state === "error" ? <RetryButton /> : <Link href="/account" prefetch={false}>Open your account</Link>}
        </section>
      ) : <>
        <WeekRing week={data.week} streak={data.streak} />
        <WeeksChart weeks={data.weeks} target={data.target} />
        <StreakCalendar trained={data.trained} today={data.today} holidayWeeks={data.holidayWeeks} firstDate={data.firstDate} />
        <TrainingLog log={data.log} />
      </>}

      <HowItWorksButton />

      <Link className="you-account" href="/account" prefetch={false}>
        <span>Account and membership</span><ChevronRight size={20} aria-hidden="true" />
      </Link>
    </div>
  );
}
