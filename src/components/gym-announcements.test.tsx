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
    const { container } = render(<GymAnnouncements now={after} />);
    expect(container.innerHTML).toBe("");
  });
  it("is in the feed for every member, linked or not", () => {
    render(<CommunityFeed now={before} />);
    expect(screen.getByRole("article", { name: "Asset Christmas Party" })).toBeTruthy();
  });
});
