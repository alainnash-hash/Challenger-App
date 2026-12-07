// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
import { MissionsDashboard } from "../missions-dashboard";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const data = {
  core: { completed: 2, target: 5, days: [true, false, true, false, false, false, false] },
  entitlements: { recovery_access: true, included_coaching_per_week: 1 },
  bonusMissions: [],
};

describe("Benchmarks on Missions ships dark", () => {
  it("is not on the page, and asks the server for nothing, unless the page says it's on", () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    render(<MissionsDashboard data={data} />);
    expect(screen.queryByRole("heading", { name: "Summer benchmark" })).toBeNull();
    cleanup();
    render(<MissionsDashboard data={data} benchmarks={false} />);
    expect(screen.queryByRole("heading", { name: "Summer benchmark" })).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  // Nash, 7 Dec: "there are 2 'summer benchmark' fix this. just add the set other benchmarks in your profile".
  it("when on, Missions shows no second Summer benchmark box, just one line to the rest in the profile", () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    render(<MissionsDashboard data={data} benchmarks />);
    expect(screen.queryByRole("heading", { name: /summer benchmark/i })).toBeNull();
    expect(screen.getByRole("link", { name: "Set your other benchmarks in your profile" }).getAttribute("href")).toBe("/account#bm-heading");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("in the season, the line sits right under the week's Summer Benchmark card, above the season list", () => {
    vi.stubGlobal("fetch", vi.fn());
    const season = {
      label: "Summer season", name: "Summer Survivor", week: 1, weeks: 6, sessions: 3, target: 20, reward: "singlet", targetPoints: 600, points: 95,
      joined: true, running: true, startsOn: "2026-12-07", lapsed: false,
      mission: { id: "c1", title: "Summer Benchmark", body: "Row 1,000 m for time.", place: "challenge" as const, proof: "time" as const, points: 50, done: false },
      challenges: [{ id: "c1", week: 1, title: "Summer Benchmark", body: "Row 1,000 m for time.", points: 50, proof: "time" as const, from: "2026-12-07", to: "2026-12-13", status: "this_week" as const }],
      share: { points: 10, claimed: false },
      holiday: { on: false, weeksUsed: 0, weeksMax: 2, awayThisWeek: 0, awayMax: 3, loggedToday: false },
    };
    render(<MissionsDashboard data={{ ...data, season }} benchmarks />);
    const card = screen.getByRole("heading", { level: 3, name: "Summer Benchmark" }).closest(".survivor-mission")!;
    const link = screen.getByRole("link", { name: "Set your other benchmarks in your profile" });
    expect(screen.getAllByRole("link", { name: /other benchmarks/ })).toHaveLength(1);
    expect(card.nextElementSibling).toBe(link);
    expect(link.compareDocumentPosition(screen.getByRole("heading", { name: "Season challenges" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("when off, there is no line to the benchmarks either", () => {
    render(<MissionsDashboard data={data} benchmarks={false} />);
    expect(screen.queryByRole("link", { name: /other benchmarks/ })).toBeNull();
  });

  it("is never shown without a linked member's progress, even when on", () => {
    render(<MissionsDashboard benchmarks />);
    expect(screen.queryByRole("heading", { name: "Summer benchmark" })).toBeNull();
    expect(screen.queryByRole("link", { name: /other benchmarks/ })).toBeNull();
  });
});
