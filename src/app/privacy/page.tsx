import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: "Privacy Policy" };

const EMAIL = "support@assethealthandperformance.com.au";

// Drafted by Claude for Nash, 8 Dec 2026 ("lets make one you draft it"); rewritten 11 Dec 2026 to match what the app
// really does (Nash: "Rewrite page to match"): the board and TV are on by default since 10 Dec
// (20261210040000_join_and_board_by_default.sql), the gym TV (20261210020000, 20261210030000), birthdays from the sync
// (src/lib/domain/tv-today.ts), recovery room self-logs (20261211010000) and private points (ledger_points, p_public).
// Every claim is checked against the code; change this page when the app changes. Not legal advice.
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="18 December 2026" other={{ href: "/terms", label: "Terms of use" }}>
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
        <li>
          The days you visit the gym, taken from your check-ins. For physio or coaching we get only the day you
          attended, never anything clinical.
        </li>
        <li>
          Your recovery room logs. When you tap &ldquo;I used the recovery room today&rdquo; on Home or scan the QR
          code in the room, we keep your member number, the day, how you logged it (app or QR code) and the time. A
          log that is undone isn&apos;t deleted: it&apos;s marked as removed, with when and whether you or staff
          removed it.
        </li>
        <li>
          What you do in the app: points, missions, workouts you log, benchmark results, goals, streaks, holiday weeks,
          rewards and singlet size.
        </li>
        <li>What you post to Community: posts, replies, high fives, photos and recipes.</li>
        <li>
          Friends you invite: when a friend scans your Bring a friend code and fills in the form, we keep a
          friend&apos;s first and last name, email and mobile, so the gym can contact them about joining, with their
          OK. We also keep whether they joined. The member who invited them sees their first name only. A
          friend&apos;s last name, email and mobile are erased as soon as they join, or erased after 60 days if they don&apos;t join.
          The gym keeps the enquiry in its contact system.
        </li>
        <li>
          For the gym TV, the gym&apos;s membership system sends us each day the first name and last initial of members
          whose birthday it is (never the date of birth or age), and visit totals for members who use the app. We keep
          these for a week.
        </li>
        <li>
          Basic security records for sign-ins: a scrambled form of your internet address and the country it came
          from, kept for 30 days to spot misuse.
        </li>
      </ul>

      <h2>Why</h2>
      <p>
        To sign you in, count your visits, award points and rewards, run challenges, the Community feed, the board
        and the gym TV, and keep the app safe. We don&apos;t sell your information and we don&apos;t use it for
        advertising.
      </p>

      <h2>Who can see it</h2>
      <ul>
        <li>Other members see your display name, photo and Community posts.</li>
        <li>
          The board and the gym TV: joining Summer Survivor puts you on the board unless you untick &ldquo;Show me on
          the gym board &amp; TV&rdquo;. Members already in the season on 10 December 2026 were put on the board then.
          You can switch it off at any time in Community, on the Board tab, with &ldquo;Hide me&rdquo;. While
          you&apos;re hidden, only you see your place.
        </li>
        <li>
          On the board in the app, members see the top 10&apos;s display names (or first names), photos and points.
        </li>
        <li>
          The TV on the gym wall shows, for members on the board only: the top 10 this week and this season (display
          name, photo, points, and sessions for the season), the 10 members with the most visits ever (display name,
          photo and visit count), and badges earned this week (display name, photo and badge). Its other screens show
          gym totals, the week&apos;s challenge and gym announcements, which name nobody.
        </li>
        <li>Staff, and anyone the gym marks as not competing, never appear on the board or the TV.</li>
        <li>
          Birthdays: on your birthday the TV shows your first name and last initial. This comes from the gym&apos;s
          membership records for every member, whether or not you use the app, and isn&apos;t tied to the board
          setting. There&apos;s no setting in the app to turn it off.
        </li>
        <li>
          Private points: check-up bonuses and days when your only visit was physio count towards your own total but
          never show on the board or the TV. Your check-up is shown only to you. Points from 1:1 coaching (PT) and
          coach-set workouts count on the board and the TV like any other points.
        </li>
        <li>
          Your recovery room logs go to the gym&apos;s own records, so a logged visit counts like a recovery room door
          scan. Staff can remove a log.
        </li>
        <li>Only you and the gym&apos;s staff see the names of friends you invite.</li>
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
        You can change your display name and photo in the app at any time, and hide yourself from the board and the
        TV or show yourself again in Community, on the Board tab. You can undo today&apos;s recovery room log in the app
        the same day. You can ask to see what we hold about you, have it corrected, or have your app account deleted.
        Deleting your app account doesn&apos;t change your gym membership.
      </p>

      <h2>Contact</h2>
      <p>
        Ask at reception or email <a href={`mailto:${EMAIL}`}>{EMAIL}</a>. If you&apos;re not happy with how we
        handle a privacy concern, you can contact the Office of the Australian Information Commissioner at oaic.gov.au.
      </p>
    </LegalPage>
  );
}
