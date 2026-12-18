import Link from "next/link";
import { UserPlus } from "lucide-react";
import type { BringAFriend, Invite } from "@/lib/member/referral-invites.server";
import { ShareInviteLink } from "./bring-a-friend-share";

export type { BringAFriend } from "@/lib/member/referral-invites.server";

// Bring a friend v2 (Nash, 17 Dec): a friend scans the member's QR and leaves their details; the member gets the
// points once the friend joins and has stayed 14 days. Nash, 15 Dec: "dont say what they win just ask evan": nothing
// here names the gym's own reward, and nothing says a friend wasn't new (they show as Invited until the invite closes).
const day = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
const numbers = new Intl.NumberFormat("en-AU");

function status(invite: Invite, points: number): string {
  if (invite.status === "paid") return `Joined · +${numbers.format(invite.points ?? points)}`;
  if (invite.status === "joined") {
    const on = invite.payOn ? new Date(`${invite.payOn}T00:00:00Z`) : null;
    return `Joined · +${numbers.format(points)}${on && !Number.isNaN(on.getTime()) ? ` on ${day.format(on)}` : ""}`;
  }
  return invite.status === "closed" ? "Closed" : "Invited";
}

export function BringAFriendCard({ data }: { data: BringAFriend }) {
  if (data.kind === "off") return null;
  return (
    <section id="bring-a-friend" className="prizes-card friend-card" aria-labelledby="friend-heading">
      <h2 id="friend-heading">Bring a friend</h2>
      {data.kind === "unavailable" ? <p className="prizes-muted">Bring a friend can’t be shown right now. Please try again soon.</p> : <>
        <p className="prizes-muted">Bring a friend who’s new to Asset. When they join, you get +{numbers.format(data.points)} points.</p>
        {/* The SVG is drawn on our own server from the member's own link (lib/referrals/qr.ts): paths only, no script. */}
        <div className="friend-qr" role="img" aria-label="QR code for your invite link" dangerouslySetInnerHTML={{ __html: data.qrSvg }} />
        {/* Breaks only after "/r/", never inside the code. */}
        <p className="friend-link">{data.url.replace(/^https?:\/\//, "").replace(/[^/]+$/, "")}<wbr /><span>{data.code}</span></p>
        <ShareInviteLink url={data.url} />
        {data.invites.length === 0 ? <p className="prizes-muted">Friends who scan your code show here.</p>
          : <ul className="friend-list" aria-label="Friends you’ve invited">
            {data.invites.map((invite) => <li key={invite.id} data-status={invite.status}>
              <span className="friend-name">{invite.firstName}</span><span className="friend-status">{status(invite, data.points)}</span>
            </li>)}
          </ul>}
      </>}
    </section>
  );
}

// The Missions card: the same mission, pointing at the member's QR on Rewards. Nothing while the card is off.
export function BringAFriendMission({ points }: { points: number | null }) {
  if (!points) return null;
  return (
    <Link className="missions-bonus-row friend-mission" href="/rewards#bring-a-friend" prefetch={false}>
      <span className="missions-bonus-icon" aria-hidden="true"><UserPlus size={20} /></span>
      <span className="missions-bonus-copy">
        <span className="missions-bonus-title">Bring a friend</span>
        <span className="missions-muted">Someone new to Asset? Your QR is on Rewards</span>
      </span>
      <span className="missions-points">+{numbers.format(points)}</span>
    </Link>
  );
}
