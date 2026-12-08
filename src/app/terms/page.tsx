import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Terms of use" };

// Drafted by Claude for Nash, 8 Dec 2026 ("lets make one you draft it"). Not legal advice: worth a check before launch.
export default function TermsPage() {
  return (
    <LegalPage title="Terms of use" updated="8 December 2026" other={{ href: "/privacy", label: "Privacy Policy" }}>
      <p>
        AHP Rewards is the members app of Asset Health &amp; Performance. By signing in you agree to these terms.
        They sit alongside your membership agreement with the gym, which still applies.
      </p>

      <h2>Who can use it</h2>
      <p>
        The app is for current Asset Health &amp; Performance members and staff. You sign in with your own email
        address and keep your sign-in codes to yourself. If your membership ends, your access to rewards ends with it.
      </p>

      <h2>Points, missions and rewards</h2>
      <p>
        Points are a thank-you for showing up. They have no cash value, can&apos;t be sold or swapped, and can&apos;t
        be moved to another member. We set how points are earned, what rewards cost and when a season starts and ends,
        and we can change these, but we won&apos;t take away a reward you have already claimed.
      </p>
      <p>
        Some missions run on trust, like sharing to your story or logging a workout away from the gym. Please be
        honest. We can correct points that were earned by mistake or by gaming the system, and we can remove points or
        rewards that weren&apos;t earned fairly.
      </p>

      <h2>Community</h2>
      <p>
        Posts, replies and photos are seen by other members. Keep it kind and keep it about training. Only share a
        photo if everyone in it is happy to be shared. No abuse, nothing offensive, nothing selling. Staff can hide or
        remove anything that breaks these rules.
      </p>
      <p>
        You own what you post. By posting you let us show it inside the app to other members. We won&apos;t use it
        outside the app without asking you first.
      </p>

      <h2>Health</h2>
      <p>
        Workouts, challenges and benchmarks in the app are general guidance, not medical advice. Train within your
        limits and talk to a coach or your doctor if you&apos;re unsure, injured or unwell.
      </p>

      <h2>The app itself</h2>
      <p>
        We work to keep the app running and your points accurate, but it may sometimes be slow, unavailable or show
        something wrong. If your points look off, tell us at reception and we&apos;ll check them against your visits.
        We can change or end the app at any time.
      </p>

      <h2>Questions</h2>
      <p>Ask at reception, or see our Privacy Policy for how to reach us.</p>
    </LegalPage>
  );
}
