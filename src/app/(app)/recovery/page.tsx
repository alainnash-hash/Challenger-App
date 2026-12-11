import Link from "next/link";
import { redirect } from "next/navigation";
import { RecoveryLinkFirst } from "@/components/recovery-link-first";
import { RecoveryLog } from "@/components/recovery-log";
import { recoveryWords } from "@/lib/domain/recovery";
import { loadRecoveryToday } from "@/lib/recovery/member";

export const dynamic = "force-dynamic";

// Where the QR poster in the recovery room points (Nash, 8 and 11 Dec: one static QR). Signed in on a plan with the
// Recovery Room, it logs today straight away (the page sends it once it's on screen, so a link opened anywhere else
// can't log for someone). Signed out: sign in, then back here. Not linked yet: link, then it logs.
export default async function RecoveryPage() {
  const state = await loadRecoveryToday();
  if (state === "signed_out") redirect("/join?then=recovery");
  return (
    <div className="recovery-page">
      <header className="page-heading"><h1>Recovery room</h1></header>
      {state === "open" || state === "logged" ? <RecoveryLog initial={state} source="qr" look="page" />
        : state === "not_linked" ? <RecoveryLinkFirst />
        : (
          <section className="recovery-log recovery-log-page" aria-labelledby="recovery-notice">
            <div className="recovery-log-copy">
              <h2 id="recovery-notice">{state === "unavailable" ? "We couldn’t check that just now" : "Not logged"}</h2>
              <p>{state === "not_eligible" ? recoveryWords.notEligible : state === "staff" ? recoveryWords.staff : "Please try again in a moment."}</p>
            </div>
            {state === "unavailable" && <a className="recovery-log-link" href="/recovery">Try again</a>}
            <Link className="recovery-log-link" href="/" prefetch={false}>Go to Home</Link>
          </section>
        )}
    </div>
  );
}
