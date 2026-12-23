import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { GymAnnouncements } from "./gym-announcements";
import { CommunityFeed } from "./community-feed";

afterEach(cleanup);

// Nash, 8 Dec: "make a system post on the community" for the Christmas party, with a graphic, the Instagram post and an RSVP link.
const before = Date.parse("2026-12-08T03:00:00Z");
const partyNight = Date.parse("2026-12-12T12:59:00Z"); // 11:59pm Saturday in Sydney
const after = Date.parse("2026-12-12T13:00:00Z"); // midnight Sydney, the party is over

describe("gym posts on Community", () => {
  it("shows the Christmas party post from the gym, with its graphic, RSVP and Instagram links", () => {
    render(<GymAnnouncements now={before} />);
    const post = screen.getByRole("article", { name: "Asset Christmas Party" });
    expect(post.textContent).toContain("Asset Health & Performance");
    expect(post.querySelector("img[src='/announcements/christmas-party-2026.png']")?.getAttribute("alt")).toBe("Asset Christmas Party. Sat Dec 12th, Swing & Serve.");
    const rsvp = screen.getByRole("link", { name: /^RSVP/ });
    expect(rsvp.getAttribute("href")).toBe("https://assethp.notion.site/7f999925f0194759a7a3dcda8db14e77?pvs=105");
    const insta = screen.getByRole("link", { name: /Instagram/ });
    expect(insta.getAttribute("href")).toBe("https://www.instagram.com/p/DfmENkPSuU3/");
    for (const link of [rsvp, insta]) {
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    }
  });
  it("stays up through the party night and goes once it's over", () => {
    render(<GymAnnouncements now={partyNight} />);
    expect(screen.queryByRole("article", { name: "Asset Christmas Party" })).toBeTruthy();
    cleanup();
    render(<GymAnnouncements now={after} />);
    expect(screen.queryByRole("article", { name: "Asset Christmas Party" })).toBeNull();
  });
  it("is in the feed for every member, linked or not", () => {
    render(<CommunityFeed now={before} />);
    expect(screen.getByRole("article", { name: "Asset Christmas Party" })).toBeTruthy();
  });
});

// Nash, 18 Dec: "can you do a system announcement for this in the community". Pinned only while the Bring a friend card
// is on (a tap must land on the card), with the points from settings, until the season ends (Sun 17 Jan, Sydney).
describe("the Bring a friend post", () => {
  const seasonLastNight = Date.parse("2027-01-17T12:59:00Z");
  const seasonOver = Date.parse("2027-01-17T13:00:00Z");
  it("says what a member earns and opens the card on Rewards, in the app", () => {
    render(<GymAnnouncements now={before} bringAFriendPoints={200} />);
    const post = screen.getByRole("article", { name: "New mission: Bring a friend" });
    expect(post.textContent).toContain("Asset Health & Performance");
    expect(screen.getByRole("heading", { level: 2, name: "New mission: Bring a friend" })).toBeTruthy();
    expect(post.textContent).toContain("+200 points for each friend who’s new to Asset and starts a paid trial or membership");
    expect(post.textContent).not.toMatch(/free session/i);
    const open = screen.getByRole("link", { name: "Bring a friend" });
    expect(open.getAttribute("href")).toBe("/rewards#bring-a-friend");
    expect(open.getAttribute("target")).toBeNull();
  });
  it("uses the points from settings", () => {
    render(<GymAnnouncements now={before} bringAFriendPoints={250} />);
    expect(screen.getByRole("article", { name: "New mission: Bring a friend" }).textContent).toContain("+250 points");
  });
  it("stays hidden while the card is off", () => {
    render(<GymAnnouncements now={before} bringAFriendPoints={null} />);
    expect(screen.queryByRole("article", { name: "New mission: Bring a friend" })).toBeNull();
  });
  it("stays up through the last night of the season and goes after", () => {
    render(<GymAnnouncements now={seasonLastNight} bringAFriendPoints={200} />);
    expect(screen.queryByRole("article", { name: "New mission: Bring a friend" })).toBeTruthy();
    cleanup();
    const { container } = render(<GymAnnouncements now={seasonOver} bringAFriendPoints={200} />);
    expect(container.innerHTML).toBe("");
  });
  it("is in the feed when the card is on", () => {
    render(<CommunityFeed now={before} bringAFriendPoints={200} />);
    expect(screen.getByRole("article", { name: "New mission: Bring a friend" })).toBeTruthy();
  });
});
