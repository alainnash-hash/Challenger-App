import Image from "next/image";
import Link from "next/link";
import { Camera, Hand, MessageCircle, SendHorizontal, Trash2, X } from "lucide-react";
import { badgeImage, badges, type BadgeId } from "@/lib/domain/badges";
import { communitySchema, goalRatio, timeAgo, type CommunityData } from "@/lib/domain/community";

const numbers = new Intl.NumberFormat("en-AU");

// Layout and copy from design/Community.dc.html. Linked members post text and
// high-five (plain forms to /api/community/*); photos, replies and the weekly
// league are not built yet, so those controls stay switched off.
// now: the request time, for "2h ago" (passed in so rendering stays pure).
// canPost: a linked member. mission: this week's Survivor app mission, when the
// member came from "Post in Community"; the post completes it.
export function CommunityFeed({ data, state = "empty", now, timeZone = "Australia/Melbourne", canPost = false, mission }: {
  data?: unknown;
  state?: "empty" | "loading" | "error";
  now: number;
  timeZone?: string;
  canPost?: boolean;
  mission?: { id: string; title: string };
}) {
  const parsed = data == null ? null : communitySchema.safeParse(data);
  const unavailable = state === "error" || (parsed !== null && !parsed.success);
  const community = state === "loading" || unavailable ? null : parsed?.data;

  return (
    <div className="community-feed" aria-busy={state === "loading"}>
      {/* The nav bar already says where you are (Nash, 4 Dec); the leaderboard gets its own card when it opens. */}
      <h1 className="sr-only">Community</h1>

      {!community && <div className="missions-access">
        {unavailable ? <p role="alert">We couldn’t load the community. Please try again.</p>
          : state === "loading" ? <p role="status">Loading the community…</p>
          : <p>Posts, shout-outs and the gym goal will appear once your gym membership is linked.</p>}
        <Link href="/account" prefetch={false}>Open your account</Link>
      </div>}

      {canPost ? (
        <form className="community-form" method="post" action="/api/community/post">
          {mission && <><span className="community-mission-tag">Week mission · {mission.title}</span>
            <input type="hidden" name="mission" value={mission.id} /></>}
          <label htmlFor="community-body">{mission ? "Your post for this week’s mission" : "Share something with the gym"}</label>
          <textarea id="community-body" name="body" required maxLength={500} autoFocus={Boolean(mission)}
            placeholder={mission ? "Tell the gym…" : "Share something with the gym…"} />
          <div className="community-form-actions">
            <span className="community-muted">Everyone in the gym can see this. Up to 500 characters.</span>
            <button type="submit" className="survivor-button">Post</button>
          </div>
        </form>
      ) : (
        <div className="community-composer">
          <button type="button" className="community-composer-prompt" disabled>Share something with the gym…</button>
          <button type="button" className="community-composer-photo" disabled aria-label="Add a photo"><Camera size={20} aria-hidden="true" /></button>
        </div>
      )}

      {community?.goal ? <GymGoal goal={community.goal} /> : null}

      {community && community.posts.length > 0 ? (
        <ul className="community-posts">
          {community.posts.map((post) => <Post key={post.id} post={post} now={now} timeZone={timeZone} interactive={canPost} />)}
        </ul>
      ) : <div className="missions-card"><p className="missions-muted">{canPost ? "No posts yet. Be the first to say hello!" : "Shout-outs and posts from the gym will appear here."}</p></div>}
    </div>
  );
}

function GymGoal({ goal }: { goal: NonNullable<CommunityData["goal"]> }) {
  return (
    <section className="community-goal" aria-labelledby="community-goal-heading">
      <div className="community-goal-top">
        <h2 id="community-goal-heading">Gym goal · {goal.month}</h2>
        <span>{numbers.format(goal.current)} / {numbers.format(goal.target)}</span>
      </div>
      <div className="community-goal-bar" role="progressbar" aria-label="Gym goal" aria-valuemin={0} aria-valuemax={goal.target}
        aria-valuenow={Math.min(goal.current, goal.target)} aria-valuetext={`${goal.current} of ${goal.target} check-ins`}>
        <div style={{ width: `${goalRatio(goal.current, goal.target) * 100}%` }} />
      </div>
      <p className="community-muted">Check-ins together · you added {numbers.format(goal.yours)} · everyone wins {goal.reward}</p>
    </section>
  );
}

// The member's badge after their name; its name is read out with it.
function NameBadge({ id }: { id?: BadgeId }) {
  if (!id) return null;
  return <Image className="community-badge" src={badgeImage(id)} alt={`${badges[id]} badge`} title={badges[id]} width={192} height={192} unoptimized />;
}

function Avatar({ initials, colour, small = false }: { initials: string; colour: string; small?: boolean }) {
  return <span className="community-avatar" data-colour={colour} data-small={small || undefined} aria-hidden="true">{initials}</span>;
}

function Post({ post, now, timeZone, interactive }: { post: CommunityData["posts"][number]; now: number; timeZone: string; interactive: boolean }) {
  const when = timeAgo(post.postedAt, now, timeZone);
  const replyCount = post.replyCount ?? post.replies.length;
  return (
    <li className="community-post" data-kind={post.kind}>
      <div className="community-post-head">
        <Avatar initials={post.author.initials} colour={post.author.colour} />
        <p className="community-post-who">
          {post.kind === "milestone"
            ? <span><strong>{post.author.name}</strong><NameBadge id={post.author.badge} /> {post.text}</span>
            : <span><strong>{post.author.name}</strong><NameBadge id={post.author.badge} /></span>}
          <span className="community-muted">
            <time dateTime={post.postedAt}>{when === "now" ? "just now" : `${when} ago`}</time>
            {post.kind === "milestone" && post.detail ? ` · ${post.detail}` : post.kind === "question" ? " · Question" : ""}
          </span>
        </p>
      </div>
      {post.photo && <Image className="community-photo" src={post.photo.src} alt={post.photo.alt} width={720} height={480} unoptimized />}
      {post.mission && <span className="community-mission-tag">Week mission · {post.mission}</span>}
      {post.kind !== "milestone" && <p className="community-text">{post.text}</p>}
      {/* Icons only (Nash, 4 Dec); each still has a spoken name. */}
      <div className="community-actions">
        {interactive ? (
          <form method="post" action="/api/community/high-five">
            <input type="hidden" name="post" value={post.id} />
            <button type="submit" className="community-icon" aria-pressed={post.highFived}
              aria-label={`${post.highFived ? "Remove your high-five" : "High-five"}, ${post.highFives} so far`}>
              <Hand size={20} aria-hidden="true" /><span aria-hidden="true">{numbers.format(post.highFives)}</span>
            </button>
          </form>
        ) : <span className="community-icon" aria-label={`${post.highFives} high-fives`}><Hand size={20} aria-hidden="true" /><span aria-hidden="true">{numbers.format(post.highFives)}</span></span>}
        {interactive && (
          <label className="community-icon" htmlFor={`reply-${post.id}`} aria-label={`Comment, ${replyCount} so far`}>
            <MessageCircle size={20} aria-hidden="true" /><span aria-hidden="true">{numbers.format(replyCount)}</span>
          </label>
        )}
        {interactive && post.mine && (
          <form method="post" action="/api/community/delete" className="community-actions-end">
            <input type="hidden" name="post" value={post.id} />
            <button type="submit" className="community-icon" aria-label="Delete your post"><Trash2 size={18} aria-hidden="true" /></button>
          </form>
        )}
      </div>
      {/* Comments show right in the feed (Nash, 4 Dec), oldest first. */}
      {post.replies.length > 0 && (
        <ul className="community-replies">
          {post.replies.map((reply) => <Reply key={reply.id} reply={reply} now={now} timeZone={timeZone} interactive={interactive} />)}
        </ul>
      )}
      {replyCount > post.replies.length && <p className="community-muted">Showing the latest {post.replies.length} of {replyCount} comments</p>}
      {interactive && (
        <form className="community-reply-form" method="post" action="/api/community/reply">
          <input type="hidden" name="post" value={post.id} />
          <input id={`reply-${post.id}`} name="body" required maxLength={300} placeholder="Add a comment…" aria-label={`Comment on ${post.author.name}’s post`} autoComplete="off" />
          <button type="submit" className="community-icon" aria-label="Post comment"><SendHorizontal size={18} aria-hidden="true" /></button>
        </form>
      )}
    </li>
  );
}

function Reply({ reply, now, timeZone, interactive }: { reply: CommunityData["posts"][number]["replies"][number]; now: number; timeZone: string; interactive: boolean }) {
  return (
    <li className="community-reply">
      <Avatar initials={reply.initials} colour={reply.colour} small />
      <p className="community-reply-bubble">
        <span><strong>{reply.name}</strong><NameBadge id={reply.badge} /> <time className="community-muted" dateTime={reply.postedAt}>{timeAgo(reply.postedAt, now, timeZone)}</time></span>
        <span>{reply.text}</span>
      </p>
      {interactive && reply.mine && (
        <form method="post" action="/api/community/delete-reply">
          <input type="hidden" name="reply" value={reply.id} />
          <button type="submit" className="community-icon" data-size="small" aria-label="Delete your comment"><X size={16} aria-hidden="true" /></button>
        </form>
      )}
    </li>
  );
}
