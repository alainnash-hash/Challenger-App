import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { BringAFriendCard, BringAFriendMission, type BringAFriend } from "./bring-a-friend";

// Bring a friend v2 (Nash, 17 Dec): the member's QR and link on Rewards, and a card on Missions that points there.
// Nash, 15 Dec: "dont say what they win just ask evan" — the gym's own reward is never named.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const data: Extract<BringAFriend, { kind: "ok" }> = {
  kind: "ok", code: "ABCDEFGH", url: "https://assetchallengerapp.vercel.app/r/ABCDEFGH", points: 200,
  qrSvg: "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\"><path d=\"M0 0h1v1H0z\"/></svg>",
  invites: [
    { id: "1", firstName: "Alex", invitedOn: "2026-12-17", status: "invited", payOn: null, points: null },
    { id: "2", firstName: "Jo", invitedOn: "2026-12-10", status: "joined", payOn: "2026-12-31", points: null },
    { id: "3", firstName: "Kim", invitedOn: "2026-12-08", status: "paid", payOn: null, points: 200 },
    { id: "4", firstName: "Lee", invitedOn: "2026-10-01", status: "closed", payOn: null, points: null },
  ],
};

describe("the Bring a friend card on Rewards", () => {
  it("shows the member's QR, link and how many points a join earns", () => {
    render(<BringAFriendCard data={data} />);
    const card = screen.getByRole("region", { name: "Bring a friend" });
    expect(card.id).toBe("bring-a-friend");
    expect(within(card).getByText("Bring a friend who’s new to Asset. When they join, you get +200 points.")).toBeTruthy();
    expect(within(card).getByRole("img", { name: "QR code for your invite link" })).toBeTruthy();
    expect(card.querySelector(".friend-link")?.textContent).toBe("assetchallengerapp.vercel.app/r/ABCDEFGH");
    expect(within(card).getByRole("button", { name: "Share link" })).toBeTruthy();
  });

  it("lists each friend by first name with how far they got", () => {
    render(<BringAFriendCard data={data} />);
    const items = within(screen.getByRole("list", { name: "Friends you’ve invited" })).getAllByRole("listitem").map((item) => item.textContent);
    expect(items).toEqual(["AlexInvited", "JoJoined · +200 on 31 Dec", "KimJoined · +200", "LeeClosed"]);
  });

  it("never names the gym's reward or says a friend wasn't new", () => {
    render(<BringAFriendCard data={data} />);
    expect(document.body.textContent).not.toMatch(/free|\$|reward|Evan|wasn.t new|already a member|payout/i);
  });

  it("shares the link with the phone's share sheet, or copies it", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, share });
    render(<BringAFriendCard data={data} />);
    fireEvent.click(screen.getByRole("button", { name: "Share link" }));
    await waitFor(() => expect(share).toHaveBeenCalledWith({ title: "Train with me at Asset", text: "Join me at Asset Health & Performance.", url: data.url }));
    expect(screen.getByRole("status").textContent).toBe("");
    cleanup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    render(<BringAFriendCard data={data} />);
    fireEvent.click(screen.getByRole("button", { name: "Share link" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(data.url));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Link copied"));
  });

  it("says so when the friends can't be loaded, and shows nothing while it's switched off", () => {
    render(<BringAFriendCard data={{ kind: "unavailable" }} />);
    expect(screen.getByText("Bring a friend can’t be shown right now. Please try again soon.")).toBeTruthy();
    cleanup();
    const { container } = render(<BringAFriendCard data={{ kind: "off" }} />);
    expect(container.innerHTML).toBe("");
  });

  it("has no friends list before anyone scans", () => {
    render(<BringAFriendCard data={{ ...data, invites: [] }} />);
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByText("Friends who scan your code show here.")).toBeTruthy();
  });
});

describe("the Bring a friend card on Missions", () => {
  it("points to the card on Rewards", () => {
    render(<BringAFriendMission points={200} />);
    const link = screen.getByRole("link", { name: /Bring a friend/ });
    expect(link.getAttribute("href")).toBe("/rewards#bring-a-friend");
    expect(link.textContent).toBe("Bring a friendSomeone new to Asset? Your QR is on Rewards+200");
  });
  it("shows nothing while it's switched off", () => {
    const { container } = render(<BringAFriendMission points={null} />);
    expect(container.innerHTML).toBe("");
  });
});
