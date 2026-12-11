import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { WelcomeSplash, welcomeGate } from "@/components/welcome/welcome-splash";
import { welcomeCopy } from "@/config/welcome";
import { getAuthEnv } from "@/lib/auth/env";
import { getAccountSession } from "@/lib/auth/session";
import { requestTime } from "@/lib/request-time";

export const dynamic = "force-dynamic";

// The front door for anyone signed out (Nash, 7 Dec: the welcome splash; Home sends signed-out visitors here).
// Its bottom half holds the same three steps as before (Evan via Nash, 7 Dec: one tap to join Summer Survivor, then the
// email, then the code). A member who is already signed in goes straight Home, on the server, so no splash flashes.
export default async function JoinPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  // From the recovery room QR (/recovery): back there once signed in. Only this one fixed path, never a URL from the query.
  const returnTo = params.then === "recovery" ? "/recovery" as const : undefined;
  if ((await getAccountSession()).status === "signed_in") redirect(returnTo ?? "/");
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  let enabled = false;
  try { enabled = getAuthEnv().emailEnabled; } catch { /* Incomplete configuration keeps delivery disabled. */ }
  // A sign-in link that failed goes straight to the email screen to get a code.
  const badLink = params.error === "invalid_link";
  return (
    <>
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: welcomeGate }} />
      <WelcomeSplash copy={welcomeCopy(requestTime())} enabled={enabled} initialStep={badLink ? "email" : "start"} returnTo={returnTo} notice={<>
        {badLink && <p role="alert" className="auth-error">This sign-in link couldn’t be used. Request a new code below.</p>}
        {/* From the recovery room QR (QA, 11 Dec): say what happens once they're in. */}
        {returnTo && <p role="status" className="auth-copy">Sign in and we’ll log today’s recovery room visit for you.</p>}
      </>} startNotice={params.status === "signed_out" && <p role="status" className="auth-copy">You’re signed out on this device.</p>} />
    </>
  );
}
