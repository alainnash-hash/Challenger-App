import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppBar } from "@/components/app-bar";
import { Button } from "@/components/ui/button";
import { getAccountSession } from "@/lib/auth/session";
import { badgeImage, badges, type BadgeId } from "@/lib/domain/badges";
import { getMembershipStatus, type MembershipStatus } from "@/lib/member/account.server";

export const dynamic = "force-dynamic";

// The Account page in the dark app look. Water is kept for the intro, sign-in
// and Summer Survivor cards (Nash, 2026-12-03). Earned badges are not built yet,
// so every badge shows as not earned.

// What a member sees after trying to link (Nash's rule: a clean email match
// links itself; anything else goes to reception).
const linkMessages: Record<string, string> = {
  none: "We couldn’t find a current gym membership with this email. Ask reception to check the email on your membership, then try again.",
  several: "This email is on more than one membership, so reception needs to link you. Ask at the front desk.",
  inactive: "The gym membership with this email isn’t current. Ask reception about it.",
  unavailable: "We couldn’t reach the gym’s system just now. Please try again in a few minutes.",
  limited: "Too many tries. Please wait 15 minutes and try again.",
};

function MembershipCard({ status, outcome }: { status: MembershipStatus; outcome?: string }) {
  if (status.linked) {
    return (
      <section className="account-card" aria-labelledby="account-membership-heading">
        <div className="account-row">
          <h2 id="account-membership-heading">Gym membership</h2>
          <span className="account-chip" data-state="linked">Linked</span>
        </div>
        {outcome === "linked" && <p role="status" className="auth-copy">Your membership is linked. Your visits now count towards your streak.</p>}
        <p className="account-help">Member number {status.memberNumber}. Your check-ins, streak and points come from your gym visits.</p>
      </section>
    );
  }
  const message = linkMessages[outcome ?? ""] ?? (status.linkIssue ? linkMessages[status.linkIssue] : undefined);
  return (
    <section className="account-card" aria-labelledby="account-membership-heading">
      <div className="account-row">
        <h2 id="account-membership-heading">Gym membership</h2>
        <span className="account-chip">Not linked yet</span>
      </div>
      {message && <p role="alert" className="account-notice">{message}</p>}
      {status.canLink ? (
        <>
          <p className="auth-copy">Link your gym membership to see your streak, points and missions. We’ll look for a membership with the email you signed in with.</p>
          <form action="/api/account/link" method="post"><Button type="submit" className="auth-button">Link my membership</Button></form>
        </>
      ) : (
        <p className="auth-copy">Your points, streaks and missions appear once your gym membership is linked to this email. Linking is coming next.</p>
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
                <p className="account-help">Badges you earn light up here and show after your name in Community.</p>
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
