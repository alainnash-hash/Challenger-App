import Link from "next/link";
import { redirect } from "next/navigation";
import { SignInForm } from "@/components/sign-in-form";
import { UnderwaterLogo } from "@/components/underwater-logo";
import { getAuthEnv } from "@/lib/auth/env";
import { getAccountSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

// The logo sits under dark moving water above the form; the form floats over
// the water on frosted glass (Nash's sketches, 2026-12-03). The water leans
// toward a finger or the mouse and ripples where it is tapped.
// First screen: one tap to join Summer Survivor (Evan via Nash, 7 Dec); then the
// email, then the code. A member who is already signed in goes straight Home.
export default async function JoinPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  if ((await getAccountSession()).status === "signed_in") redirect("/");
  const params = await searchParams;
  let enabled = false;
  try { enabled = getAuthEnv().emailEnabled; } catch { /* Incomplete configuration keeps delivery disabled. */ }
  // A sign-in link that failed goes straight to the email screen to get a code.
  const badLink = params.error === "invalid_link";
  return (
    <main id="main-content" className="standalone-content join-page" tabIndex={-1}>
      <UnderwaterLogo className="join-water" anchorId="join-logo-slot" interactive />
      <div id="join-logo-slot" className="join-logo-space" role="img" aria-label="Asset Health & Performance" />
      <section className="join-glass" aria-labelledby="join-heading">
        {badLink && <p role="alert" className="auth-error">This sign-in link couldn’t be used. Request a new code below.</p>}
        {params.status === "signed_out" && <p role="status" className="auth-copy">You’re signed out on this device.</p>}
        <SignInForm enabled={enabled} initialStep={badLink ? "email" : "start"} />
      </section>
      <Link className="auth-back" href="/">Back to Home</Link>
    </main>
  );
}
