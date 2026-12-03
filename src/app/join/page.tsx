import Link from "next/link";
import { SignInForm } from "@/components/sign-in-form";
import { UnderwaterLogo } from "@/components/underwater-logo";
import { getAuthEnv } from "@/lib/auth/env";

export const dynamic = "force-dynamic";

// The logo sits under dark moving water at the top; the sign-in form floats
// over the water on frosted glass (Nash's sketch, 2026-12-03).
export default async function JoinPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  let enabled = false;
  try { enabled = getAuthEnv().emailEnabled; } catch { /* Incomplete configuration keeps delivery disabled. */ }
  return (
    <main id="main-content" className="standalone-content join-page" tabIndex={-1}>
      <UnderwaterLogo className="join-water" scale={0.46} offsetY={-0.74} />
      <div className="join-logo-space" role="img" aria-label="Asset Health & Performance" />
      <section className="join-glass" aria-labelledby="join-heading">
        <p className="auth-eyebrow">AHP Rewards</p>
        <h1 id="join-heading">Sign in</h1>
        <p className="auth-copy">Your gym. Your progress. Your rewards.</p>
        {params.error === "invalid_link" && <p role="alert" className="auth-error">This sign-in link couldn’t be used. Request a new code below.</p>}
        {params.status === "signed_out" && <p role="status" className="auth-copy">You’re signed out on this device.</p>}
        <SignInForm enabled={enabled} />
      </section>
      <Link className="auth-back" href="/">Back to Home</Link>
    </main>
  );
}
