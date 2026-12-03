import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppBar } from "@/components/app-bar";
import { LinkButton, LinkOutcome } from "@/components/link-membership";
import { Button } from "@/components/ui/button";
import { getAccountSession } from "@/lib/auth/session";
import { badgeImage, badges, type BadgeId } from "@/lib/domain/badges";
import { getMembershipStatus, type MembershipStatus } from "@/lib/member/account.server";

export const dynamic = "force-dynamic";

// The Account page in the dark app look. Water is kept for the intro, sign-in
// and Summer Survivor cards (Nash, 2026-12-03). Earned badges are not built yet,
// so every badge shows as not earned.

// What a member sees after trying to link (Nash's rule: a clean email match
// links itself; anything else goes to reception). A Map, so an odd ?link=
// value (say "__proto__") is just unknown.
const linkMessages = new Map<string, string>([
  ["none", "We couldn’t find a current gym membership with this email. Ask reception to check the email on your membership, then try again."],
  ["several", "This email is on more than one membership, so reception needs to link you. Ask at reception."],
  ["inactive", "The membership on this email isn’t active right now. If you’ve just joined or renewed, reception can link you."],
  ["email_taken", "This email is already used by another Rewards account. Please contact the gym."],
  ["reverify", "For your security, sign out and sign in again with a code from your email, then link your membership."],
  ["unavailable", "We couldn’t reach the gym’s system just now. Please try again in a few minutes."],
  ["limited", "Too many tries. Please wait 15 minutes and try again."],
]);
// Cases only reception can fix: trying again won't help, so no Link button.
const receptionOnly = new Set(["several", "inactive", "email_taken"]); // email_taken: contact the gym (no reception queue entry)

function MembershipCard({ status, outcome }: { status: MembershipStatus; outcome?: string }) {
  if (status.linked) {
    return (
      <section className="account-card" aria-labelledby="account-membership-heading">
        <div className="account-row">
          <h2 id="account-membership-heading">Gym membership</h2>
          <span className="account-chip" data-state="linked">Linked</span>
        </div>
        {outcome === "linked" && <LinkOutcome tone="good" message="Your membership is linked. Your visits now count towards your streak." />}
        <p className="account-help">Member number {status.memberNumber}. Your check-ins, streak and points come from your gym visits.</p>
        {outcome === "linked" && <Link className="auth-button account-next" href="/">See your streak</Link>}
      </section>
    );
  }
  const shown = outcome && linkMessages.has(outcome) ? outcome : status.linkIssue && linkMessages.has(status.linkIssue) ? status.linkIssue : undefined;
  const message = shown ? linkMessages.get(shown) : undefined;
  return (
    <section className="account-card" aria-labelledby="account-membership-heading">
      <div className="account-row">
        <h2 id="account-membership-heading">Gym membership</h2>
        <span className="account-chip">Not linked yet</span>
      </div>
      {message && (outcome === shown ? <LinkOutcome tone="attention" message={message} /> : <p className="account-notice">{message}</p>)}
      {!status.canLink ? (
        <p className="auth-copy">Linking isn’t available right now. Reception can help.</p>
      ) : shown && receptionOnly.has(shown) ? null : (
        <>
          <p className="auth-copy">Link your gym membership to see your streak, points and missions. We’ll look for a membership with the email you signed in with.</p>
          <form action="/api/account/link" method="post"><LinkButton disabled={shown === "limited"} secondary={Boolean(shown)} /></form>
        </>
      )}
      <p className="account-help">If the gym has a different email for you, let reception know.</p>
    </section>
  );
}
export default async function AccountPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getAccountSession();
  if (session.status === "signed_out") redirect("/join");
  const params = await searchParams;
  const membership = session.status === "signed_in" ? await getMembershipStatus() : null;
  const outcome = typeof params.link === "string" ? params.link : undefined;
  return (
    <div className="app-shell">
      <AppBar closeHref="/" />
      <main id="main-content" className="app-content account-content" tabIndex={-1}>
        <div className="account-page">
          <header className="page-heading">
            <h1>Your account</h1>
          </header>
          {session.status === "signed_in" && session.email && <p className="account-signed-in">Signed in as <span className="account-email">{session.email}</span></p>}
          {session.status === "unavailable" ? (
            <div className="account-card" role="alert">
              <p className="auth-copy">We couldn’t verify your session. Please try again.</p>
              <Link className="account-retry" href="/account" prefetch={false}>Try again</Link>
            </div>
          ) : (
            <>
              {membership && <MembershipCard status={membership} outcome={outcome} />}
              <section className="account-card" aria-labelledby="account-badges-heading">
                <h2 id="account-badges-heading">Badges</h2>
                <p className="account-help">Badges are coming soon. You’ll earn them for streaks, challenges and more, and they’ll show after your name in Community.</p>
                <ul className="account-badges">
                  {(Object.keys(badges) as BadgeId[]).map((id) => (
                    <li key={id}>
                      <Image src={badgeImage(id)} alt="" width={192} height={192} unoptimized />
                      <span>{badges[id]}</span><span className="sr-only">, not earned yet</span>
                    </li>
                  ))}
                </ul>
              </section>
              {params.error === "sign_out" && <p role="alert" className="auth-error">We couldn’t sign you out. Please try again.</p>}
              <form action="/auth/sign-out" method="post"><Button type="submit" className="auth-button account-sign-out" variant="outline">Sign out</Button></form>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
