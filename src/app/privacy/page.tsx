import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Privacy Policy" };

const EMAIL = "support@assethealthandperformance.com.au";

// Drafted by Claude for Nash, 8 Dec 2026 ("lets make one you draft it"). Written against what the app actually
// stores (see database.types.ts). Not legal advice: worth a check before launch. Update it when the app collects more.
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="8 December 2026" other={{ href: "/terms", label: "Terms of use" }}>
      <p>
        This explains what AHP Rewards, the members app of Asset Health &amp; Performance, keeps about you, why, and
        who can see it. We handle it under the Australian Privacy Principles.
      </p>

      <h2>What we keep</h2>
      <ul>
        <li>Your email address and first name, and the display name and profile photo you choose.</li>
        <li>
          Your membership details from the gym&apos;s membership system: your member number, plan and whether your
          membership is active.
        </li>
        <li>The days you visit the gym, taken from your check-ins.</li>
        <li>
          What you do in the app: points, missions, workouts you log, benchmark results, goals, streaks, holiday weeks,
          rewards and singlet size.
        </li>
        <li>What you post to Community: posts, replies, high fives, photos and recipes.</li>
        <li>
          Basic security records for sign-ins: a scrambled form of your internet address and the country it came
          from, kept for 30 days to spot misuse.
        </li>
      </ul>

      <h2>Why</h2>
      <p>
        To sign you in, count your visits, award points and rewards, run challenges and the Community feed, and keep
        the app safe. We don&apos;t sell your information and we don&apos;t use it for advertising.
      </p>

      <h2>Who can see it</h2>
      <ul>
        <li>Other members see your display name, photo and Community posts.</li>
        <li>
          Your name appears on the weekly leaderboard only if you turn that on. It&apos;s off unless you choose it.
        </li>
        <li>Asset Health &amp; Performance staff can see your app activity to run the program and help you.</li>
        <li>
          The services that run the app: Supabase stores the data in Sydney, Vercel hosts the app in Sydney, and our
          customer messaging system sends your sign-in codes by email.
        </li>
      </ul>

      <h2>Photos</h2>
      <p>
        Photos you post are resized on your phone and the hidden details inside them, like location, are removed
        before they&apos;re stored. Staff can remove any photo.
      </p>

      <h2>Cookies</h2>
      <p>The app uses one cookie to keep you signed in. There are no advertising or tracking cookies.</p>

      <h2>Your choices</h2>
      <p>
        You can change your display name and photo in the app at any time. You can ask to see what we hold about
        you, have it corrected, or have your app account deleted. Deleting your app account doesn&apos;t change your
        gym membership.
      </p>

      <h2>Contact</h2>
      <p>
        Ask at reception or email <a href={`mailto:${EMAIL}`}>{EMAIL}</a>. If you&apos;re not happy with how we
        handle a privacy concern, you can contact the Office of the Australian Information Commissioner at oaic.gov.au.
      </p>
    </LegalPage>
  );
}
