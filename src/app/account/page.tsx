import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Button } from "@/components/ui/button";
import { getVerifiedSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function AccountPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await getVerifiedSession();
  if (session === "signed_out") redirect("/join");
  const params = await searchParams;
  return (
    <main id="main-content" className="standalone-content" tabIndex={-1}>
      <Image src="/ahp-logo.png" alt="Asset Health & Performance" width={480} height={380} className="join-logo" unoptimized priority />
      <h1>Your account</h1>
      {session === "unavailable" ? (
        <section className="auth-card" role="alert">
          <p>We couldn’t verify your session. Please try again.</p>
          <Link className="auth-back" href="/account" prefetch={false}>Try again</Link>
        </section>
      ) : (
        <section className="auth-card">
          <h2 className="auth-subheading">You’re signed in</h2>
          <p className="auth-copy">Gym membership linking is coming next. Your member rewards will be available after your membership is linked.</p>
          {params.error === "sign_out" && <p role="alert" className="auth-error">We couldn’t sign you out. Please try again.</p>}
          <form action="/auth/sign-out" method="post"><Button type="submit" className="auth-button" variant="outline">Sign out</Button></form>
        </section>
      )}
      <Link className="auth-back" href="/">Back to Home</Link>
    </main>
  );
}
