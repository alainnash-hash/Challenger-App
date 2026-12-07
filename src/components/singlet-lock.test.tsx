// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
import { SingletLock } from "./singlet-lock";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); refresh.mockReset(); });

const season = (extra: object = {}) => ({ joined: true, singletSize: null, singletOrderBy: "2027-01-10", singletLocked: false, sessions: 3, target: 20, points: 120, targetPoints: 600, ...extra });
const answer = (outcome: string) => vi.fn(async () => Response.json({ outcome }));
const choose = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));
const lockIn = async () => { await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Lock in my size|Save new size/ })); }); };

describe("the four states", () => {
  it("joined, no size yet: asks to lock one in, with both cuts of chips, and the note", () => {
    render(<SingletLock season={season()} />);
    expect(screen.getByText("Lock in your singlet size")).toBeTruthy();
    expect(screen.getByRole("group", { name: "Men’s" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Women’s" })).toBeTruthy();
    expect(screen.getAllByRole("radio")).toHaveLength(13);
    expect((screen.getByRole("button", { name: "Lock in my size" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("You can change it until Sun 10 Jan. Earn it by hitting 20 sessions and 600 points.")).toBeTruthy();
  });

  it("works from the very start: no target reached, not even in the pre-season", () => {
    render(<SingletLock season={season({ sessions: 0, points: 0 })} />);
    expect(screen.getAllByRole("radio")).toHaveLength(13);
  });

  it("size set, before the cut-off: 'Your size: Women’s M', saved, with Change until the date", () => {
    render(<SingletLock season={season({ singletSize: "womens-m" })} />);
    expect(screen.getByText("Women’s M").closest("p")?.textContent).toContain("Your size: Women’s M");
    expect(screen.getByText("Saved")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change" })).toBeTruthy();
    expect(screen.getByText("(until Sun 10 Jan)")).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByText(/locked for ordering/)).toBeNull();
  });

  it("size set, after the cut-off: locked for ordering, no Change, no chips", () => {
    render(<SingletLock season={season({ singletSize: "womens-m", singletLocked: true })} />);
    expect(screen.getByText("Women’s M").closest("p")?.textContent).toContain("Your size: Women’s M");
    expect(screen.getByText("locked for ordering")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
  });

  it("after the cut-off with no size yet: a late first pick is still allowed, with a plain warning", () => {
    render(<SingletLock season={season({ singletLocked: true })} />);
    expect(screen.getAllByRole("radio")).toHaveLength(13);
    expect(screen.getByText(/Size changes have closed \(Sun 10 Jan\)\. Once you save, your size can't be changed\./)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lock in my size" })).toBeTruthy();
  });

  it("not joined: says to join, with a link to do it, and no chips", () => {
    render(<SingletLock season={season({ joined: false })} />);
    expect(screen.getByText("Join Summer Survivor to lock in a size.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Join Summer Survivor" }).getAttribute("href")).toBe("/");
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("button", { name: /Lock in my size/ })).toBeNull();
  });

  it("leaves the date out rather than guess it, when the season doesn't give one", () => {
    render(<SingletLock season={season({ singletOrderBy: undefined })} />);
    expect(screen.getByText(/You can change it until the order cut-off\./)).toBeTruthy();
    cleanup();
    render(<SingletLock season={season({ singletSize: "mens-l", singletOrderBy: undefined })} />);
    expect(screen.getByRole("button", { name: "Change" })).toBeTruthy();
    expect(screen.queryByText(/until/)).toBeNull();
  });
});

describe("sending a size, and what comes back", () => {
  it("locks in the chosen size, then shows it with Change", async () => {
    const fetchMock = answer("saved");
    vi.stubGlobal("fetch", fetchMock);
    render(<SingletLock season={season()} />);
    choose("Women’s M");
    expect((screen.getByRole("button", { name: "Lock in my size" }) as HTMLButtonElement).disabled).toBe(false);
    await lockIn();
    await waitFor(() => expect(screen.getByText("Saved")).toBeTruthy());
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, { method: string; body: FormData }];
    expect(url).toBe("/api/survivor/singlet");
    expect(init.body.get("size")).toBe("womens-m");
    expect(screen.getByText("Size saved.")).toBeTruthy();
    expect(screen.getByText("Women’s M")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Change" })).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
  });

  it("changes a saved size before the cut-off, and Cancel puts it back", async () => {
    vi.stubGlobal("fetch", answer("saved"));
    render(<SingletLock season={season({ singletSize: "mens-l" })} />);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(screen.getByText("Change your singlet size")).toBeTruthy();
    expect((screen.getByRole("radio", { name: "Men’s L" }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole("button", { name: "Save new size" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByText("Men’s L")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    choose("Men’s XL");
    await lockIn();
    await waitFor(() => expect(screen.getByText("Men’s XL")).toBeTruthy());
    expect(screen.getByText("Size saved.")).toBeTruthy();
  });

  it("the cut-off passing while the screen was open: 'locked' turns it into the locked state", async () => {
    vi.stubGlobal("fetch", answer("locked"));
    render(<SingletLock season={season({ singletSize: "mens-l" })} />);
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    choose("Men’s XL");
    await lockIn();
    await waitFor(() => expect(screen.getByText("locked for ordering")).toBeTruthy());
    expect(screen.getByText(/Sizes are locked/)).toBeTruthy();
    expect(screen.getByText("Men’s L")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
  });

  it.each([
    ["invalid", "Pick a size from the list."],
    ["not_joined", "Join Survivor first"],
    ["not_current", "Your membership isn’t current, so Survivor is paused. Please see reception."],
    ["not_linked", "Link your membership first"],
    ["not_running", "Summer Survivor isn’t running right now."],
    ["limited", "That’s a lot at once. Please wait a minute."],
    ["unavailable", "That didn’t go through. Please try again."],
  ])("says '%s' in plain words and keeps the picker open with the choice", async (outcome, words) => {
    vi.stubGlobal("fetch", answer(outcome));
    render(<SingletLock season={season()} />);
    choose("Men’s S");
    await lockIn();
    await waitFor(() => expect(screen.getByText(words)).toBeTruthy());
    expect(screen.getAllByRole("radio")).toHaveLength(13);
    expect((screen.getByRole("radio", { name: "Men’s S" }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("an answer it doesn't know is never shown as saved", async () => {
    vi.stubGlobal("fetch", answer("something_new"));
    render(<SingletLock season={season()} />);
    choose("Men’s S");
    await lockIn();
    await waitFor(() => expect(screen.getByText("That didn’t go through. Please try again.")).toBeTruthy());
    expect(screen.queryByText("Saved")).toBeNull();
  });
});

describe("no dead clicks", () => {
  it("every button and link on every state does something", () => {
    for (const extra of [{}, { singletSize: "mens-m" }, { singletSize: "mens-m", singletLocked: true }, { joined: false }, { singletLocked: true }]) {
      render(<SingletLock season={season(extra)} />);
      for (const button of screen.queryAllByRole("button")) {
        // A button is either a submit (form action) or has a click handler; a disabled one says so.
        const isSubmit = (button as HTMLButtonElement).type === "submit";
        expect(isSubmit || !(button as HTMLButtonElement).disabled).toBe(true);
      }
      for (const link of screen.queryAllByRole("link")) expect(link.getAttribute("href")).toBeTruthy();
      cleanup();
    }
  });
});
