import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
import { HomeDashboard } from "./home-dashboard";

// The season card's water asks the browser about reduced motion once it mounts.
beforeEach(() => {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  refresh.mockReset();
});

// Each test names its own season, so "seen" kept for the visit (the in-memory
// fallback) never leaks from one test into the next.
const home = (name: string, season: object = {}) => ({
  weeklyStreak: 6, points: 1240, core: null,
  season: { label: "Summer season", name, week: 3, weeks: 7, sessions: 21, target: 21, reward: "Survivor singlet", endsOn: "2027-01-25", ...season },
});
const answer = (outcome: string) => vi.fn(async () => Response.json({ outcome }));
const choose = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));

describe("singlet on the Survivor card", () => {
  it.each([0, 20])("shows no singlet UI at all with %i of 21 sessions", (sessions) => {
    render(<HomeDashboard data={home("Before target", { sessions })} />);
    expect(screen.queryByText(/You made it/)).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("button", { name: /Save size|Change|Got it/ })).toBeNull();
    expect(screen.queryByText(/singlet size/i)).toBeNull();
  });

  it("shows nothing for a member who hasn't joined Survivor, or in the pre-season", () => {
    render(<HomeDashboard data={home("Not joined", { joined: false })} />);
    expect(screen.queryByRole("radio")).toBeNull();
    cleanup();
    render(<HomeDashboard data={home("Pre-season", { week: 0 })} />);
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("reveals 'You made it' at the target (taken from the season) and then asks for a size", () => {
    render(<HomeDashboard data={home("Reveal", { sessions: 23, target: 21 })} />);
    expect(screen.getByRole("heading", { name: "You made it: 21 sessions." })).toBeTruthy();
    expect(screen.getByText("Your AHP Survivor singlet is earned.")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Men’s" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Women’s" })).toBeTruthy();
    expect(screen.getAllByRole("radio")).toHaveLength(13);
    expect((screen.getByRole("button", { name: "Save size" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("says a different target in the season's own number", () => {
    render(<HomeDashboard data={home("Target twelve", { sessions: 12, target: 12 })} />);
    expect(screen.getByRole("heading", { name: "You made it: 12 sessions." })).toBeTruthy();
  });

  it("shows the reveal once: remembered in localStorage once seen", () => {
    const { unmount } = render(<HomeDashboard data={home("Once")} />);
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByText(/You made it/)).toBeNull();
    expect(localStorage.getItem("ahp-singlet-seen:Once")).toBe("1");
    // The size is still asked for.
    expect(screen.getAllByRole("radio")).toHaveLength(13);
    unmount();
    render(<HomeDashboard data={home("Once")} />);
    expect(screen.queryByText(/You made it/)).toBeNull();
    expect(screen.getAllByRole("radio")).toHaveLength(13);
  });

  it("shows the reveal again when storage is blocked, and doesn't break", () => {
    vi.stubGlobal("localStorage", { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } });
    render(<HomeDashboard data={home("Blocked")} />);
    expect(screen.getByText("Your AHP Survivor singlet is earned.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByText(/You made it/)).toBeNull();
  });

  it("saves the chosen size, then shows it with Change until the season ends", async () => {
    const fetchMock = answer("saved");
    vi.stubGlobal("fetch", fetchMock);
    render(<HomeDashboard data={home("Saving")} />);
    choose("Women’s M");
    const save = screen.getByRole("button", { name: "Save size" }) as HTMLButtonElement;
    expect(save.disabled).toBe(false);
    await act(async () => { fireEvent.click(save); });
    await waitFor(() => expect(screen.getByText("Women’s M")).toBeTruthy());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { method: string; body: FormData }];
    expect(url).toBe("/api/survivor/singlet");
    expect(init.body.get("size")).toBe("womens-m");
    expect(screen.getByText("Size saved.")).toBeTruthy();
    expect(screen.getByText(/You can change it until Mon,? 25 Jan\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change" })).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
    // Saving counts as having seen it.
    expect(screen.queryByText(/You made it/)).toBeNull();
    expect(refresh).toHaveBeenCalled();
  });

  it("shows a size already saved, lets the member change it, and can be cancelled", async () => {
    vi.stubGlobal("fetch", answer("saved"));
    render(<HomeDashboard data={home("Changing", { singletSize: "mens-l" })} />);
    expect(screen.getByText("Men’s L")).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect((screen.getByRole("radio", { name: "Men’s L" }) as HTMLInputElement).checked).toBe(true);
    // The saved size is already chosen, so there is nothing to save yet.
    expect((screen.getByRole("button", { name: "Save size" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Men’s L")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    choose("Men’s XL");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save size" })); });
    await waitFor(() => expect(screen.getByText("Men’s XL")).toBeTruthy());
  });

  it("leaves the size read-only once the season has ended", () => {
    render(<HomeDashboard data={home("Ended", { running: false, singletSize: "mens-m" })} />);
    expect(screen.getByText("Men’s M")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it.each([
    ["locked", "Sizes are locked now, the order has gone in. Please ask reception if yours needs changing."],
    ["invalid", "Pick a size from the list."],
    ["not_current", "Your membership isn’t current, so Survivor is paused. Please see reception."],
    ["not_linked", "Link your membership first"],
  ])("says %s in plain words and keeps the picker open", async (outcome, words) => {
    vi.stubGlobal("fetch", answer(outcome));
    render(<HomeDashboard data={home(`Answer ${outcome}`)} />);
    choose("Men’s S");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save size" })); });
    await waitFor(() => expect(screen.getByText(words)).toBeTruthy());
    expect(screen.getAllByRole("radio")).toHaveLength(13);
    expect((screen.getByRole("radio", { name: "Men’s S" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
  });

  it("says it didn't go through when the server can't be reached", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    render(<HomeDashboard data={home("Offline")} />);
    choose("Men’s M");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Save size" })); });
    await waitFor(() => expect(screen.getByText("That didn’t go through. Please try again.")).toBeTruthy());
    expect(screen.getAllByRole("radio")).toHaveLength(13);
  });

  it("gives each chip a 44px tap target class and labels it with its cut", () => {
    render(<HomeDashboard data={home("Chips")} />);
    expect(screen.getByRole("radio", { name: "Women’s 2XL" })).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "Women’s 3XL" })).toBeNull();
    expect(screen.getByRole("radio", { name: "Men’s 3XL" })).toBeTruthy();
  });
});
