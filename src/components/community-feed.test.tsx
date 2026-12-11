import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
import { CommunityFeed } from "./community-feed";

afterEach(cleanup);

const now = Date.parse("2026-12-03T08:00:00Z");
// Local fixture; the public Community route never supplies posts.
const fixture = {
  goal: { month: "December", current: 812, target: 1000, yours: 9, reward: "a free recovery session" },
  posts: [
    { id: "p1", author: { name: "Jess A.", initials: "JA", colour: "lime" }, postedAt: "2026-12-03T06:00:00Z", kind: "milestone",
      text: "hit an 8-week streak", detail: "unlocked a free PT session", highFives: 14, photo: { src: "/fixture/post.jpg", alt: "Jess after leg day" } },
    { id: "p2", author: { name: "Dana K.", initials: "DK", colour: "orange" }, postedAt: "2026-12-03T03:00:00Z", kind: "question",
      text: "Anyone keen for a Saturday 7am run?", highFives: 6, replies: [
        { id: "r1", name: "Rico T.", initials: "RT", colour: "orange", postedAt: "2026-12-03T04:00:00Z", text: "I'm in." },
        { id: "r2", name: "Mia P.", initials: "MP", colour: "lime", postedAt: "2026-12-03T07:00:00Z", text: "Count me in for next Saturday!" },
      ] },
  ],
};

describe("Community presentation", () => {
  it("shows no invented posts and keeps posting switched off before linking", () => {
    render(<CommunityFeed now={now} />);
    expect(screen.getByText(/once your gym membership is linked/)).toBeTruthy();
    expect(screen.getByText("Shout-outs and posts from the gym will appear here.")).toBeTruthy();
    expect(screen.queryByText(/Jess|Gym goal/)).toBeNull();
    // No post box at all before linking (QA, 11 Dec: a greyed-out one still looked tappable); the card says where to link.
    expect(screen.queryByRole("button", { name: /Share something with the gym/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add a photo" })).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByRole("link", { name: "Open your account" }).getAttribute("href")).toBe("/account");
    // The page title is for screen readers; the nav bar shows where you are.
    expect(screen.getByRole("heading", { name: "Community", level: 1 }).className).toContain("sr-only");
  });
  it("shows the gym goal and posts from supplied data", () => {
    render(<CommunityFeed data={fixture} now={now} />);
    const bar = screen.getByRole("progressbar", { name: "Gym goal" });
    expect(bar.getAttribute("aria-valuenow")).toBe("812");
    expect(screen.getByText("812 / 1,000")).toBeTruthy();
    expect(screen.getByText("Check-ins together · you added 9.")).toBeTruthy();
    // The goal stays; its reward isn't promised for now (Nash, 7 Dec).
    expect(screen.queryByText(/free recovery session|wins/)).toBeNull();
    expect(screen.getByText("hit an 8-week streak")).toBeTruthy();
    expect(screen.getByText("2h ago")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Jess after leg day" })).toBeTruthy();
    expect(screen.getByLabelText("14 high-fives")).toBeTruthy();
  });
  it("shows every comment right in the feed", () => {
    render(<CommunityFeed data={fixture} now={now} />);
    expect(screen.getByText("Count me in for next Saturday!")).toBeTruthy();
    expect(screen.getAllByRole("listitem").filter((item) => item.className === "community-reply")).toHaveLength(2);
  });
  it("lets a linked member comment, and delete only their own comment", () => {
    const posts = fixture.posts.map((post, index) => (index === 1 ? { ...post, replies: (post.replies ?? []).map((reply, n) => ({ ...reply, mine: n === 0 })) } : post));
    render(<CommunityFeed data={{ ...fixture, posts }} now={now} canPost />);
    expect(screen.getAllByRole("textbox", { name: /^Comment on/ }).length).toBe(2);
    expect(screen.getAllByRole("button", { name: "Delete your comment" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Post comment" })[0]!.closest("form")?.getAttribute("action")).toBe("/api/community/reply");
  });
  it("shows a member's badge after their name, and only known badges", () => {
    const jess = fixture.posts[0]!;
    const withBadges = { ...fixture, posts: [{ ...jess, author: { ...jess.author, badge: "streak-8" } },
      { ...fixture.posts[1], replies: [{ id: "r2", name: "Mia P.", initials: "MP", postedAt: "2026-12-03T07:00:00Z", text: "Count me in!", badge: "summer-survivor" }] }] };
    render(<CommunityFeed data={withBadges} now={now} />);
    expect(screen.getByRole("img", { name: "8-week streak badge" }).getAttribute("src")).toBe("/badges/streak-8.webp");
    expect(screen.getByRole("img", { name: "Summer Survivor badge" })).toBeTruthy();
    expect(screen.getAllByRole("img", { name: /badge$/ })).toHaveLength(2);
    cleanup();
    // "locked" is artwork for a badge not yet earned, never one to show off.
    render(<CommunityFeed data={{ posts: [{ ...jess, author: { ...jess.author, badge: "locked" } }] }} now={now} />);
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.queryByRole("img", { name: /badge$/ })).toBeNull();
  });
  it("discards invalid data and hides stale posts while loading or failing", () => {
    const { rerender } = render(<CommunityFeed data={{ posts: [{ ...fixture.posts[0], kind: "physio" }] }} now={now} />);
    expect(screen.getByRole("alert").textContent).toContain("couldn’t load");
    expect(screen.queryByText(/Jess/)).toBeNull();
    rerender(<CommunityFeed state="loading" data={fixture} now={now} />);
    expect(screen.getByRole("status").textContent).toBe("Loading the community…");
    expect(screen.queryByText("812 / 1,000")).toBeNull();
  });
});
