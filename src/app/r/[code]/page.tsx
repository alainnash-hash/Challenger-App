import type { Metadata } from "next";
import { headers } from "next/headers";
import Image from "next/image";
import { ReferralInviteForm } from "@/components/referral-invite-form";
import { adminStore } from "@/lib/admin/store";
import { INVITE_CODE } from "@/lib/referrals/invite-input";
import { clientAddress, takeRateLimit } from "@/lib/security/rate-limit";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "You’re invited", robots: { index: false, follow: false } };

// Where a friend lands when they scan a member's code (Bring a friend v2, Nash 17 Dec: "his friends scans their code
// on their phone"). Public: no sign-in. It names who invited them and nothing else about that member.
export default async function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  const code = (await params).code.toUpperCase();
  let target: { firstName: string | null } | null = null;
  let unavailable = false;
  if (INVITE_CODE.test(code)) {
    // Per address, so nobody can try codes until one works. A limiter that can't answer refuses too.
    const address = clientAddress(new Request("https://invite.local", { headers: await headers() }));
    if (await takeRateLimit("referral-invite-view", address, 60, 3600) !== "ok") unavailable = true;
    else try { target = await adminStore().referralTarget(code); } catch { unavailable = true; }
  }
  return (
    <main className="invite-page">
      <Image className="join-logo" src="/ahp-logo.png" alt="Asset Health & Performance" width={240} height={190} priority />
      {target ? (
        <>
          <h1 className="invite-heading">{target.firstName ?? "A friend"} invited you to train at Asset Health &amp; Performance.</h1>
          <p className="auth-copy">Leave your details and someone from the gym will get in touch about joining.</p>
          <ReferralInviteForm code={code} />
        </>
      ) : unavailable ? (
        <>
          <h1 className="invite-heading">This page can’t load right now</h1>
          <p className="auth-copy">Please try again in a few minutes.</p>
        </>
      ) : (
        <>
          <h1 className="invite-heading">This invite link isn&apos;t valid</h1>
          <p className="auth-copy">Check the link with the person who sent it, or ask at the front desk.</p>
        </>
      )}
    </main>
  );
}
