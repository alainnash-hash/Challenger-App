import Link from "next/link";
import { UserPlus } from "lucide-react";
import type { BringAFriend, Invite } from "@/lib/member/referral-invites.server";
import { ShareInviteLink, ShowInviteQr } from "./bring-a-friend-share";

export type { BringAFriend } from "@/lib/member/referral-invites.server";

// Bring a friend v2 (Nash, 17 Dec): a friend scans the member's QR and leaves their details; the member gets the
// points the day the friend starts a paid trial or membership (Nash, 18 Dec). Nash, 15 Dec: "dont say what they win
// just ask evan": nothing here names the gym's own reward, and nothing says a friend wasn't new (they show as Invited
// until the invite closes). Layout (Nash, 18 Dec, "Share first, QR on tap"): the points, how it works, Share my link,
// and the QR full screen on tap, since members mostly share from home.
const numbers = new Intl.NumberFormat("en-AU");

function status(invite: Invite, points: number): string {
  if (invite.status === "paid") return `Signed up · +${numbers.format(invite.points ?? points)}`;
  return invite.status === "closed" ? "Closed" : "Invited";
}

export function BringAFriendCard({ data }: { data: BringAFriend }) {
  if (data.kind === "off") return null;
  return (
    <section id="bring-a-friend" className="prizes-card friend-card" aria-labelledby="friend-heading">
      <h2 id="friend-heading">Bring a friend</h2>
      {data.kind === "unavailable" ? <p className="prizes-muted">Bring a friend can’t be shown right now. Please try again soon.</p> : <OkCard data={data} />}
    </section>
  );
}

function OkCard({ data }: { data: Extract<BringAFriend, { kind: "ok" }> }) {
  const points = numbers.format(data.points);
  // Breaks only after "/r/", never inside the code.
  const link = <>{data.url.replace(/^https?:\/\//, "").replace(/[^/]+$/, "")}<wbr /><span>{data.code}</span></>;
  const signedUp = data.invites.filter((invite) => invite.status === "paid").length;
  return <>
    <p className="friend-points"><strong>+{points}</strong><span>points for each friend who’s new to Asset and signs up</span></p>
    <ol className="friend-steps" aria-label="How it works">
      <li>They open your link or scan your code.</li>
      <li>They start a paid trial or membership.</li>
      <li>You get +{points} once they’ve started.</li>
    </ol>
    <div className="friend-actions">
      <ShareInviteLink url={data.url} />
      <ShowInviteQr qrSvg={data.qrSvg} link={link} />
    </div>
    <p className="friend-link">{link}</p>
    <div className="friend-friends">
      <h3>Your friends{data.invites.length > 0 ? <>{" "}<span>{signedUp} of {data.invites.length} signed up</span></> : null}</h3>
      {data.invites.length === 0 ? <p className="prizes-muted">Friends who open your link or scan your code show here.</p>
        : <ul className="friend-list" aria-label="Friends you’ve invited">
          {data.invites.map((invite) => <li key={invite.id} data-status={invite.status}>
            <span className="friend-name">{invite.firstName}</span><span className="friend-status">{status(invite, data.points)}</span>
          </li>)}
        </ul>}
    </div>
  </>;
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
