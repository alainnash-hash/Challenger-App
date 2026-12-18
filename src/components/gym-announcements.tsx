import Image from "next/image";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { liveAnnouncements } from "@/content/announcements";

// The gym's own posts, pinned at the top of the feed for every member until the event is over.
// `now`: the request time, so rendering stays pure. bringAFriendPoints: null while that card is off.
export function GymAnnouncements({ now, bringAFriendPoints = null }: { now: number; bringAFriendPoints?: number | null }) {
  const live = liveAnnouncements(now, bringAFriendPoints);
  if (live.length === 0) return null;
  return <>
    {live.map((item) => (
      <article key={item.id} className="community-post gym-post" aria-label={item.title}>
        <div className="community-post-head">
          <span className="community-avatar gym-post-avatar" aria-hidden="true">
            <Image src="/icons/icon-192.png" alt="" width={72} height={72} unoptimized />
          </span>
          <p className="community-post-who">
            <span><strong>Asset Health &amp; Performance</strong></span>
            <span className="community-muted">Pinned</span>
          </p>
        </div>
        {item.image
          ? <Image className="gym-post-image" src={item.image.src} alt={item.image.alt} width={item.image.width} height={item.image.height} unoptimized />
          : <h2 className="gym-post-title">{item.title}</h2>}
        <p className="community-text">{item.text}</p>
        <div className="gym-post-links">
          {item.links.map((link) => link.internal ? (
            <Link key={link.href} className="survivor-button" data-tone={link.primary ? undefined : "quiet"} href={link.href} prefetch={false}>{link.label}</Link>
          ) : (
            <a key={link.href} className="survivor-button" data-tone={link.primary ? undefined : "quiet"} href={link.href} target="_blank" rel="noopener noreferrer">
              {link.label}<ExternalLink size={16} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
            </a>
          ))}
        </div>
      </article>
    ))}
  </>;
}
