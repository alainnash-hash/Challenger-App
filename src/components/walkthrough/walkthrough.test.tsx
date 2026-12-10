// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AUTO_KEY, SCENES, SEEN_KEY } from "@/lib/domain/walkthrough";

// The water on the season card needs WebGL; the picture around it is what these tests are about.
vi.mock("../underwater-logo", () => ({ UnderwaterLogo: () => null }));
// The player is loaded on demand in the app; the tests want it there straight away.
vi.mock("next/dynamic", async () => {
  const { WalkthroughPlayer } = await import("./walkthrough-player");
  return { default: () => WalkthroughPlayer };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));

let reduced = false;
beforeEach(() => {
  reduced = false;
  localStorage.clear();
  vi.useFakeTimers();
  window.matchMedia = vi.fn((query: string) => ({ matches: reduced && query.includes("reduce"), media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
});
afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks(); document.documentElement.style.overflow = ""; });

// The card keeps what it was told in memory too, so each test starts from a fresh copy of the module.
async function load() {
  vi.resetModules();
  const cards = await import("./start-here");
  const player = await import("./walkthrough-player");
  return { ...cards, ...player };
}
const caption = () => document.querySelector(".wt-text")?.textContent;
const play = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

describe("Start here on Home", () => {
  it("shows on a first visit, and opens the player", async () => {
    const { StartHereCard } = await load();
    render(<StartHereCard />);
    expect(screen.getByText("Start here")).toBeTruthy();
    expect(screen.getByText("How Summer Survivor works · about a minute")).toBeTruthy();
    click(/^Start here/);
    expect(screen.getByRole("dialog", { name: "How Summer Survivor works" })).toBeTruthy();
  });

  it("stays away once it has been watched, or put away", async () => {
    localStorage.setItem(SEEN_KEY, "seen");
    let { StartHereCard } = await load();
    const first = render(<StartHereCard />);
    expect(screen.queryByText("Start here")).toBeNull();
    first.unmount();
    localStorage.setItem(SEEN_KEY, "dismissed");
    ({ StartHereCard } = await load());
    render(<StartHereCard />);
    expect(screen.queryByText("Start here")).toBeNull();
  });

  it("can be put away with the close button, and remembers that", async () => {
    const { StartHereCard } = await load();
    render(<StartHereCard />);
    click("Hide Start here");
    expect(screen.queryByText("Start here")).toBeNull();
    expect(localStorage.getItem(SEEN_KEY)).toBe("dismissed");
  });

  it("shows anyway when the phone's storage is blocked, and can still be put away for now", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("SecurityError"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("SecurityError"); });
    const { StartHereCard } = await load();
    render(<StartHereCard />);
    expect(screen.getByText("Start here")).toBeTruthy();
    click("Hide Start here");
    expect(screen.queryByText("Start here")).toBeNull();
  });

  it("goes away for good once the walkthrough has been watched to the end", async () => {
    const { StartHereCard } = await load();
    render(<StartHereCard />);
    click(/^Start here/);
    for (let at = 0; at < SCENES.length - 1; at += 1) play(SCENES[at]!.ms);
    expect(caption()).toBe(SCENES.at(-1)!.caption);
    expect(localStorage.getItem(SEEN_KEY)).toBe("seen");
    click("Let’s go");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("Start here")).toBeNull();
  });

  it("is on the Home page for a linked member, at the top", async () => {
    vi.resetModules();
    const { HomeDashboard } = await import("../home-dashboard");
    render(<HomeDashboard data={{ displayName: "Member One", weeklyStreak: 1, points: 10, history: [], core: { completed: 1, target: 3, days: [true, false, false, false, false, false, false] }, entitlements: { recovery_access: false, included_coaching_per_week: 0 }, bonusMissions: [] }} />);
    const start = screen.getByText("Start here");
    const streak = screen.getByText("Weekly streak");
    expect(start.compareDocumentPosition(streak) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    cleanup();
    render(<HomeDashboard />);
    expect(screen.queryByText("Start here")).toBeNull();
  });
});

describe("the player", () => {
  it("is a modal dialog with the scenes in order, moving on by itself", async () => {
    const { WalkthroughPlayer } = await load();
    render(<WalkthroughPlayer onClose={() => {}} />);
    const dialog = screen.getByRole("dialog", { name: "How Summer Survivor works" });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    for (const [index, scene] of SCENES.entries()) {
      expect(caption()).toBe(scene.caption);
      expect(screen.getByText(`${index + 1} of ${SCENES.length} · ${scene.name}`)).toBeTruthy();
      if (index === SCENES.length - 1) break;
      play(scene.ms - 1);
      expect(caption()).toBe(scene.caption);
      play(1);
    }
  });

  it("shows the challenge detail on its own scene only", async () => {
    const { WalkthroughPlayer } = await load();
    render(<WalkthroughPlayer onClose={() => {}} />);
    expect(screen.queryByText(/Summer Benchmark: enter your 1,000 m row time/)).toBeNull();
    for (let at = 0; at < SCENES.findIndex((scene) => scene.id === "challenge"); at += 1) click("Next scene");
    expect(screen.getByText("Week 1, Summer Benchmark: enter your 1,000 m row time.")).toBeTruthy();
    expect(caption()).toBe("One challenge a week, 50 points each.");
  });

  it("stops the clock while a finger is down, and carries on when it lifts", async () => {
    const { WalkthroughPlayer } = await load();
    render(<WalkthroughPlayer onClose={() => {}} />);
    const dialog = screen.getByRole("dialog");
    play(3000);
    fireEvent.pointerDown(dialog);
    expect(dialog.hasAttribute("data-playing")).toBe(false);
    play(60_000);
    expect(caption()).toBe(SCENES[0]!.caption);
    fireEvent.pointerUp(window);
    expect(dialog.hasAttribute("data-playing")).toBe(true);
    play(SCENES[0]!.ms - 3000 - 1);
    expect(caption()).toBe(SCENES[0]!.caption);
    play(1);
    expect(caption()).toBe(SCENES[1]!.caption);
  });

  it("doesn't skip ahead when a long press lets go on the picture, but a quick tap does", async () => {
    const { WalkthroughPlayer } = await load();
    render(<WalkthroughPlayer onClose={() => {}} />);
    const stage = document.querySelector(".wt-stage")!;
    fireEvent.pointerDown(screen.getByRole("dialog"));
    play(800);
    fireEvent.pointerUp(window);
    fireEvent.click(stage);
    expect(caption()).toBe(SCENES[0]!.caption);
    fireEvent.pointerDown(screen.getByRole("dialog"));
    fireEvent.pointerUp(window);
    fireEvent.click(stage);
    expect(caption()).toBe(SCENES[1]!.caption);
  });

  it("puts the singlet first in its scene, with a stand-in if the photo is missing", async () => {
    const { WalkthroughPlayer } = await load();
    render(<WalkthroughPlayer onClose={() => {}} />);
    click("Next scene"); click("Next scene");
    expect(caption()).toBe(SCENES[2]!.caption);
    const hero = document.querySelector(".wt-hero")!;
    expect(hero).toBeTruthy();
    const photo = hero.querySelector("img.wt-hero-photo")!;
    expect(photo.getAttribute("src")).toContain("singlet.webp");
    fireEvent.error(photo);
    expect(hero.querySelector("img")).toBeNull();
    expect(hero.querySelector(".wt-hero-fallback")).toBeTruthy();
    expect(hero.textContent).toContain("AHP Survivor singlet");
  });

  it("mentions the waiting singlet on the last scene", async () => {
    const { WalkthroughPlayer } = await load();
    render(<WalkthroughPlayer onClose={() => {}} />);
    for (let at = 0; at < SCENES.length - 1; at += 1) click("Next scene");
    expect(screen.getByText("Your singlet is waiting.")).toBeTruthy();
  });

  it("skips on a tap, and goes back and forward with the arrows", async () => {
    const { WalkthroughPlayer } = await load();
    render(<WalkthroughPlayer onClose={() => {}} />);
    expect((screen.getByRole("button", { name: "Previous scene" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(document.querySelector(".wt-stage")!);
    expect(caption()).toBe(SCENES[1]!.caption);
    click("Next scene");
    expect(caption()).toBe(SCENES[2]!.caption);
    click("Previous scene");
    expect(caption()).toBe(SCENES[1]!.caption);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowRight" });
    expect(caption()).toBe(SCENES[2]!.caption);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowLeft" });
    expect(caption()).toBe(SCENES[1]!.caption);
  });

  it("can be paused, and carries on from where it stopped", async () => {
    const { WalkthroughPlayer } = await load();
    render(<WalkthroughPlayer onClose={() => {}} />);
    play(4000);
    click("Pause");
    play(60_000);
    expect(caption()).toBe(SCENES[0]!.caption);
    click("Play");
    play(SCENES[0]!.ms - 4000 - 100);
    expect(caption()).toBe(SCENES[0]!.caption);
    play(200);
    expect(caption()).toBe(SCENES[1]!.caption);
  });

  it("ends on 'Let's go', which closes it, and counts as watched", async () => {
    const { WalkthroughPlayer } = await load();
    const onClose = vi.fn();
    render(<WalkthroughPlayer onClose={onClose} />);
    for (let at = 0; at < SCENES.length - 1; at += 1) click("Next scene");
    expect(caption()).toBe("Share your progress and tag @assethp #summersurvivor.");
    expect(screen.queryByRole("button", { name: "Next scene" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
    expect(localStorage.getItem(SEEN_KEY)).toBe("seen");
    play(120_000);
    expect(caption()).toBe("Share your progress and tag @assethp #summersurvivor.");
    click("Let’s go");
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("closes with Escape or the close button, and doesn't count as watched if left early", async () => {
    const { WalkthroughPlayer } = await load();
    const onClose = vi.fn();
    render(<WalkthroughPlayer onClose={onClose} />);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    click("Close");
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(localStorage.getItem(SEEN_KEY)).toBeNull();
  });

  it("keeps keyboard focus inside, and gives it back to the opener on close", async () => {
    // A phone where it has already opened by itself once, so this opening is the member's own tap.
    localStorage.setItem(AUTO_KEY, "1");
    const { StartHereCard } = await load();
    render(<StartHereCard />);
    const opener = screen.getByRole("button", { name: /^Start here/ });
    opener.focus();
    fireEvent.click(opener);
    const dialog = screen.getByRole("dialog");
    expect(document.activeElement).toBe(dialog);
    const buttons = [...dialog.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
    const first = buttons[0]!;
    const last = buttons.at(-1)!;
    expect(first.getAttribute("aria-label")).toBe("Close");
    last.focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(document.activeElement).toBe(first);
    first.focus();
    fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
    expect(document.documentElement.style.overflow).toBe("hidden");
    click("Close");
    expect(document.activeElement).toBe(opener);
    expect(document.documentElement.style.overflow).toBe("");
  });

  it("has a real-text caption and no moving picture a screen reader has to read", async () => {
    const { WalkthroughPlayer } = await load();
    render(<WalkthroughPlayer onClose={() => {}} />);
    expect(document.querySelector(".wt-caption")?.getAttribute("aria-live")).toBe("polite");
    expect(document.querySelector(".wt-scene")?.getAttribute("aria-hidden")).toBe("true");
  });
});

describe("with reduced motion", () => {
  it("is a plain stepper: same words, no autoplay, no pause, back and next in words", async () => {
    reduced = true;
    const { WalkthroughPlayer } = await load();
    render(<WalkthroughPlayer onClose={() => {}} />);
    expect(document.querySelector(".wt")?.hasAttribute("data-static")).toBe(true);
    expect(screen.getByText(`Step 1 of ${SCENES.length} · The season`)).toBeTruthy();
    play(120_000);
    expect(caption()).toBe(SCENES[0]!.caption);
    expect(screen.queryByRole("button", { name: /Pause|Play/ })).toBeNull();
    for (const [index, scene] of SCENES.entries()) {
      expect(caption()).toBe(scene.caption);
      expect(screen.getByText(`Step ${index + 1} of ${SCENES.length} · ${scene.name}`)).toBeTruthy();
      if (index < SCENES.length - 1) fireEvent.click(screen.getByRole("button", { name: "Next scene" }));
    }
    expect(screen.getByRole("button", { name: "Let’s go" })).toBeTruthy();
    click("Previous scene");
    expect(caption()).toBe(SCENES.at(-2)!.caption);
  });

  it("shows the finished picture straight away: the timer already reads 20:00", async () => {
    reduced = true;
    const { WalkthroughPlayer } = await load();
    render(<WalkthroughPlayer onClose={() => {}} />);
    const holiday = SCENES.findIndex((scene) => scene.id === "holiday");
    for (let at = 0; at < holiday; at += 1) click("Next scene");
    expect(caption()).toBe(SCENES[holiday]!.caption);
    expect(document.querySelector(".holiday-timer time")?.textContent).toBe("20:00");
  });
});

// Nash, 7 Dec: after the 600 points, show how points are earned, with the live numbers ("Show the live numbers").
describe("the points scene", () => {
  it("comes straight after the singlet scene", () => {
    const goals = SCENES.findIndex((scene) => scene.id === "goals");
    expect(SCENES[goals + 1]?.id).toBe("points");
    expect(SCENES[goals + 1]?.caption).toBe("How you earn points: every visit counts, and some count for more.");
  });
  it("shows each way to earn, with its points", async () => {
    const { Scene } = await import("./scenes");
    render(<Scene id="points" animate />);
    const rows = [...document.querySelectorAll(".wt-earn-list li")].map((row) => row.textContent);
    expect(rows).toEqual([
      "Gym visitEach day you train+10",
      "Recovery roomEach day you use it, on top of the visit+15",
      "1:1 coaching sessionOnce a week+100",
      "Check-upOnce a month, just for you+50",
      "Weekly challengeOne a week+50",
      "Share your progressTag @assethp, once a week+10",
    ]);
  });
  it("uses the app's private word for the clinic visit, and shows nobody's own status", async () => {
    const { Scene } = await import("./scenes");
    render(<Scene id="points" animate />);
    const text = document.querySelector(".wt-scene")?.textContent ?? "";
    expect(text).not.toMatch(/physio/i);
    expect(text).not.toMatch(/done|last one|not yet/i);
  });
});

describe("on You", () => {
  it("opens the same walkthrough from 'How Summer Survivor works'", async () => {
    vi.resetModules();
    const { YouProfile } = await import("../you/you-profile");
    render(<YouProfile />);
    click("How Summer Survivor works");
    expect(screen.getByRole("dialog", { name: "How Summer Survivor works" })).toBeTruthy();
    expect(caption()).toBe(SCENES[0]!.caption);
  });
});

// Nash, 7 Dec: "when fresh or first open and registered or signedup. show the how to and the rules immedietly".
describe("the first Home after joining", () => {
  const dialog = () => screen.queryByRole("dialog", { name: "How Summer Survivor works" });

  // The water intro is gone (Nash, 7 Dec), so nothing is waited for.
  it("opens the walkthrough by itself straight away", async () => {
    const { StartHereCard } = await load();
    render(<StartHereCard />);
    expect(dialog()).toBeTruthy();
    expect(Number(localStorage.getItem(AUTO_KEY))).toBeGreaterThan(0); // when it opened (the join popup waits for the next visit)
  });

  it("opens by itself only once: closed early, the Start here card stays, but it doesn't pop up again", async () => {
    let { StartHereCard } = await load();
    const first = render(<StartHereCard />);
    click("Close");
    expect(dialog()).toBeNull();
    expect(screen.getByText("Start here")).toBeTruthy();
    first.unmount();
    ({ StartHereCard } = await load());
    render(<StartHereCard />);
    expect(dialog()).toBeNull();
    expect(screen.getByText("Start here")).toBeTruthy();
  });

  it("doesn't open by itself for someone who has already watched it or put it away", async () => {
    localStorage.setItem(SEEN_KEY, "dismissed");
    const { StartHereCard } = await load();
    render(<StartHereCard />);
    expect(dialog()).toBeNull();
  });
});
