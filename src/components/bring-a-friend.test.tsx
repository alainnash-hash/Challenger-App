import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { BringAFriendCard, BringAFriendMission, type BringAFriend } from "./bring-a-friend";

// Bring a friend v2 (Nash, 17 Dec): the member's link and QR on Rewards, and a card on Missions that points there.
// Nash, 18 Dec ("Share first, QR on tap"): +200 up top, the three steps, Share my link, and the QR full screen on tap.
// Nash, 15 Dec: "dont say what they win just ask evan" — the gym's own reward is never named.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const data: Extract<BringAFriend, { kind: "ok" }> = {
  kind: "ok", code: "ABCDEFGH", url: "https://assetchallengerapp.vercel.app/r/ABCDEFGH", points: 200,
  qrSvg: "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 10 10\"><path d=\"M0 0h1v1H0z\"/></svg>",
  invites: [
    { id: "1", firstName: "Alex", invitedOn: "2026-12-17", status: "invited", points: null },
    { id: "3", firstName: "Kim", invitedOn: "2026-12-08", status: "paid", points: 200 },
    { id: "4", firstName: "Lee", invitedOn: "2026-10-01", status: "closed", points: null },
  ],
};

describe("the Bring a friend card on Rewards", () => {
  it("leads with the points, then how it works, then sharing", () => {
    render(<BringAFriendCard data={data} />);
    const card = screen.getByRole("region", { name: "Bring a friend" });
    expect(card.id).toBe("bring-a-friend");
    expect(card.querySelector(".friend-points")?.textContent).toBe("+200points for each friend who’s new to Asset and signs up");
    const steps = within(within(card).getByRole("list", { name: "How it works" })).getAllByRole("listitem").map((item) => item.textContent);
    expect(steps).toEqual(["They open your link or scan your code.", "They start a paid trial or membership.", "You get +200 once they’ve started."]);
    expect(within(card).getByRole("button", { name: "Share my link" })).toBeTruthy();
    expect(within(card).getByRole("button", { name: "Show my QR" })).toBeTruthy();
    expect(card.querySelector(".friend-link")?.textContent).toBe("assetchallengerapp.vercel.app/r/ABCDEFGH");
  });

  it("opens the QR full screen to scan, and closes it", () => {
    const showModal = vi.fn(function (this: HTMLDialogElement) { this.setAttribute("open", ""); });
    const close = vi.fn(function (this: HTMLDialogElement) { this.removeAttribute("open"); });
    vi.stubGlobal("HTMLDialogElement", class extends HTMLElement {});
    Object.assign(HTMLElement.prototype, { showModal, close });
    try {
      render(<BringAFriendCard data={data} />);
      fireEvent.click(screen.getByRole("button", { name: "Show my QR" }));
      expect(showModal).toHaveBeenCalledTimes(1);
      const dialog = screen.getByRole("dialog", { name: "Scan to train at Asset" });
      expect(within(dialog).getByRole("img", { name: "QR code for your invite link" }).innerHTML).toContain("<path");
      expect(dialog.querySelector(".friend-link")?.textContent).toBe("assetchallengerapp.vercel.app/r/ABCDEFGH");
      expect(dialog.getAttribute("closedby")).toBe("any");
      expect(within(dialog).getByRole("button", { name: "Done" })).toBeTruthy();
    } finally {
      delete (HTMLElement.prototype as Partial<{ showModal: unknown; close: unknown }>).showModal;
      delete (HTMLElement.prototype as Partial<{ showModal: unknown; close: unknown }>).close;
    }
  });

  it("lists each friend by first name with how far they got, and how many signed up", () => {
    render(<BringAFriendCard data={data} />);
    expect(screen.getByRole("heading", { level: 3, name: "Your friends 1 of 3 signed up" })).toBeTruthy();
    const items = within(screen.getByRole("list", { name: "Friends you’ve invited" })).getAllByRole("listitem").map((item) => item.textContent);
    expect(items).toEqual(["AlexInvited", "KimSigned up · +200", "LeeClosed"]);
  });

  it("never names the gym's reward or says a friend wasn't new", () => {
    render(<BringAFriendCard data={data} />);
    expect(document.body.textContent).not.toMatch(/free|\$|reward|Evan|wasn.t new|already a member|payout/i);
  });

  // Nash, 23 Dec: a shared sentence plus link was copied as one piece of text and opened as a Google search. Only the
  // link goes to the share sheet, so Copy copies just the link.
  it("shares the link with the phone's share sheet, or copies it", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { ...navigator, share });
    render(<BringAFriendCard data={data} />);
    fireEvent.click(screen.getByRole("button", { name: "Share my link" }));
    await waitFor(() => expect(share).toHaveBeenCalledWith({ url: data.url }));
    expect(screen.getByRole("status").textContent).toBe("");
    cleanup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    render(<BringAFriendCard data={data} />);
    fireEvent.click(screen.getByRole("button", { name: "Share my link" }));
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
    expect(screen.queryByRole("list", { name: "Friends you’ve invited" })).toBeNull();
    expect(screen.getByText("Friends who open your link or scan your code show here.")).toBeTruthy();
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
