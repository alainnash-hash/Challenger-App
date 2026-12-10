import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
import { JoinPrompt } from "./join-prompt";
import { AUTO_KEY, markAutoOpened, SEEN_KEY } from "@/lib/domain/walkthrough";
import { JOIN_PROMPT_KEY, joinPromptEligible } from "@/lib/domain/join-prompt";

// Nash, 10 Dec (via Jimmy): "can you just ask them in the rewards app when they opened it to join like a popup".
const NOW = Date.parse("2026-12-10T09:00:00+11:00");
const season = {
  name: "Summer Survivor", sessions: 0, target: 20, targetPoints: 600, reward: "Survivor singlet" as string | null,
  joined: false, lapsed: false, coach: undefined as boolean | undefined, endsOn: "2027-01-17",
};
const day = 86_400_000;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  localStorage.clear();
  // The walkthrough has already opened by itself on an earlier visit.
  localStorage.setItem(AUTO_KEY, "1");
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("who is asked", () => {
  it("a linked member in the season who hasn't joined, until the season ends", () => {
    expect(joinPromptEligible(season, "2026-12-10")).toBe(true);
    expect(joinPromptEligible(season, "2027-01-17")).toBe(true);
    expect(joinPromptEligible(season, "2027-01-18")).toBe(false);
    expect(joinPromptEligible({ ...season, joined: true }, "2026-12-10")).toBe(false);
    expect(joinPromptEligible({ ...season, lapsed: true }, "2026-12-10")).toBe(false);
    // Staff never compete; they can still join from the card.
    expect(joinPromptEligible({ ...season, coach: true }, "2026-12-10")).toBe(false);
  });
});

describe("the join popup on Home", () => {
  it("asks once the page is ready: the goal, the reward, a big Join now and Not now", async () => {
    render(<JoinPrompt season={season} />);
    const dialog = await screen.findByRole("dialog", { name: "Join Summer Survivor" });
    expect(dialog.textContent).toContain("20 sessions and 600 points by the end of the season");
    expect(dialog.textContent).toContain("Finish for your Survivor singlet");
    expect(within(dialog).getByRole("button", { name: "Join now" }).closest("form")?.getAttribute("action")).toBe("/api/survivor/join");
    expect(within(dialog).getByRole("button", { name: "Not now" })).toBeTruthy();
  });
  it("asks to show them on the gym board & TV, ticked to start with; unticked, the join says so", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ outcome: "joined" }));
    vi.stubGlobal("fetch", fetch);
    render(<JoinPrompt season={season} />);
    const box = await screen.findByRole("checkbox", { name: "Show me on the gym board & TV" });
    expect((box as HTMLInputElement).checked).toBe(true);
    const sent = () => fetch.mock.calls.at(-1)![1].body as FormData;
    fireEvent.click(box);
    fireEvent.click(screen.getByRole("button", { name: "Join now" }));
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(sent().get("board_asked")).toBe("1");
    expect(sent().get("board")).toBeNull();
  });
  it("Not now puts it away for 3 days on this phone, then it asks again", async () => {
    const { unmount } = render(<JoinPrompt season={season} />);
    fireEvent.click(await screen.findByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(Number(localStorage.getItem(JOIN_PROMPT_KEY))).toBe(NOW + 3 * day);
    unmount();
    vi.setSystemTime(NOW + 3 * day - 1);
    const second = render(<JoinPrompt season={season} />);
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
    second.unmount();
    vi.setSystemTime(NOW + 3 * day);
    render(<JoinPrompt season={season} />);
    expect(await screen.findByRole("dialog", { name: "Join Summer Survivor" })).toBeTruthy();
  });
  it.each([["Escape", () => fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" })],
    ["the close button", () => fireEvent.click(screen.getByRole("button", { name: "Close" }))]])("closing with %s counts as Not now", async (_name, close) => {
    render(<JoinPrompt season={season} />);
    await screen.findByRole("dialog");
    close();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(Number(localStorage.getItem(JOIN_PROMPT_KEY))).toBe(NOW + 3 * day);
  });
  it("Join now joins with the existing action, closes, and the welcome notice follows", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ outcome: "joined" }));
    vi.stubGlobal("fetch", fetch);
    const heard = vi.fn();
    window.addEventListener("ahp-action", heard);
    render(<JoinPrompt season={season} />);
    fireEvent.click(await screen.findByRole("button", { name: "Join now" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(fetch).toHaveBeenCalledWith("/api/survivor/join", expect.objectContaining({ method: "POST" }));
    expect((heard.mock.calls[0]![0] as CustomEvent).detail).toEqual({ outcome: "joined" });
    window.removeEventListener("ahp-action", heard);
  });
  it("stays open with the reason if joining fails, so the member can try again", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ outcome: "unavailable" })));
    render(<JoinPrompt season={season} />);
    fireEvent.click(await screen.findByRole("button", { name: "Join now" }));
    await waitFor(() => expect(screen.getByRole("dialog").textContent).toContain("couldn’t join"));
    expect(screen.getByRole("button", { name: "Join now" })).toHaveProperty("disabled", false);
  });
  it("never shows to staff, to someone already in, or once the season is over", async () => {
    for (const other of [{ ...season, coach: true }, { ...season, joined: true }, { ...season, endsOn: "2026-12-09" }]) {
      const { unmount } = render(<JoinPrompt season={other} />);
      await act(async () => {});
      expect(screen.queryByRole("dialog")).toBeNull();
      unmount();
    }
  });
  // Jimmy, 10 Dec: "walkthrough first, the popup on the next open".
  it("waits for the next open when the walkthrough is opening by itself now", async () => {
    localStorage.clear();
    render(<JoinPrompt season={season} />);
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
    cleanup();
    // The walkthrough's card opened it in the same visit (its effect ran first): still no popup this visit.
    vi.setSystemTime(performance.timeOrigin + 1000);
    markAutoOpened();
    render(<JoinPrompt season={season} />);
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("shows nothing if the phone can't remember (storage blocked), rather than every time", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    render(<JoinPrompt season={season} />);
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
    vi.restoreAllMocks();
  });
  it("a member who already watched or hid the walkthrough is asked straight away", async () => {
    localStorage.clear();
    localStorage.setItem(SEEN_KEY, "dismissed");
    render(<JoinPrompt season={season} />);
    expect(await screen.findByRole("dialog", { name: "Join Summer Survivor" })).toBeTruthy();
  });
});
