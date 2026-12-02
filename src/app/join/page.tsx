import Image from "next/image";
import Link from "next/link";
import { SignInForm } from "@/components/sign-in-form";
import { getAuthEnv } from "@/lib/auth/env";

export const dynamic = "force-dynamic";

export default async function JoinPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  let enabled = false;
  try { enabled = getAuthEnv().emailEnabled; } catch { /* Incomplete configuration keeps delivery disabled. */ }
  return (
    <main id="main-content" className="standalone-content" tabIndex={-1}>
      <Image
        src="/ahp-logo.png"
        alt="Asset Health & Performance"
        width={480}
        height={380}
        className="join-logo"
        unoptimized
        priority
      />
      <p className="auth-eyebrow">AHP Rewards</p>
      <h1>Sign in</h1>
      <p className="auth-copy">Your gym. Your progress. Your rewards.</p>
      {params.error === "invalid_link" && <p role="alert" className="auth-error">This sign-in link couldn’t be used. Request a new link in this browser.</p>}
      {params.status === "signed_out" && <p role="status" className="auth-copy">You’re signed out on this device.</p>}
      <SignInForm enabled={enabled} />
      <Link className="auth-back" href="/">Back to Home</Link>
    </main>
  );
}
