import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/server", () => ({ connection: async () => undefined }));
import SamplePage from "@/app/(app)/sample/page";
import { HomeDashboard } from "./home-dashboard";

afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

const base = {
  weeklyStreak: 6, points: 1240, core: null,
  season: { label: "Summer season", name: "Fixture Season", week: 3, weeks: 7, sessions: 5, target: 21, reward: "Survivor singlet" },
};

describe("season card", () => {
  it("shows supplied season progress and what is left to the reward", () => {
    render(<HomeDashboard data={base} />);
    expect(screen.getByRole("heading", { name: "Fixture Season" })).toBeTruthy();
    expect(screen.getByText("Summer season · Week 3 of 7")).toBeTruthy();
    expect(screen.getByText("5 of 21 sessions")).toBeTruthy();
    expect(screen.getByText("16 sessions to your Survivor singlet")).toBeTruthy();
    const bar = screen.getByRole("progressbar", { name: "Fixture Season sessions" });
    expect(bar.getAttribute("aria-valuenow")).toBe("5");
    expect(bar.getAttribute("aria-valuemax")).toBe("21");
  });
  // Nash, 8 Dec: "lessen the descriptions. if no need dont add".
  it("adds no line when nothing needs explaining", () => {
    const { container } = render(<HomeDashboard data={base} />);
    expect(container.querySelector(".season-copy")).toBeNull();
    expect(screen.queryByText(/count automatically/)).toBeNull();
  });
  it("keeps the real count past the target while the bar stays full", () => {
    render(<HomeDashboard data={{ ...base, season: { ...base.season, sessions: 23 } }} />);
    expect(screen.getByText("23 of 21 sessions")).toBeTruthy();
    expect(screen.getByText("Your Survivor singlet is earned")).toBeTruthy();
    expect(screen.getByRole("progressbar", { name: "Fixture Season sessions" }).getAttribute("aria-valuenow")).toBe("21");
  });
  it("is absent without a season, and hidden while loading or unlinked", () => {
    const { rerender } = render(<HomeDashboard data={{ ...base, season: undefined }} />);
    expect(screen.queryByText(/Week \d+ of/)).toBeNull();
    rerender(<HomeDashboard state="loading" data={base} />);
    expect(screen.queryByRole("heading", { name: "Fixture Season" })).toBeNull();
    rerender(<HomeDashboard />);
    expect(screen.queryByRole("heading", { name: "Fixture Season" })).toBeNull();
  });
  it("discards the whole payload when the season is impossible", () => {
    render(<HomeDashboard data={{ ...base, season: { ...base.season, week: 8 } }} />);
    expect(screen.getByRole("alert").textContent).toContain("couldn’t load");
    expect(screen.queryByText("1,240")).toBeNull();
  });
});

describe("design-review sample page", () => {
  it("is labelled as sample data outside production", async () => {
    render(await SamplePage({ searchParams: Promise.resolve({}) }));
    expect(screen.getByRole("note").textContent).toContain("Sample data");
    // On the Home card and the Missions strip.
    expect(screen.getAllByRole("heading", { name: "Summer Survivor" })).toHaveLength(2);
  });
  it("does not exist in production", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    await expect(SamplePage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NOT_FOUND");
  });
});

// Staff "use app, never compete" (Nash, 8 Dec): a coach's card keeps their progress, never says the singlet is
// earned, and points them to pick a size (Nash, 8 Dec: "just let them pick").
describe("a coach's season card", () => {
  it("shows their sessions, asks for a size until they have one, and never says the singlet is earned", () => {
    render(<HomeDashboard data={{ ...base, season: { ...base.season, sessions: 21, coach: true } }} />);
    expect(screen.getByText("21 of 21 sessions")).toBeTruthy();
    expect(screen.getByText("Pick your singlet size")).toBeTruthy();
    expect(screen.queryByText(/don’t get the singlet/)).toBeNull();
    cleanup();
    render(<HomeDashboard data={{ ...base, season: { ...base.season, sessions: 21, coach: true, singletSize: "mens-m" } }} />);
    expect(screen.queryByText("Pick your singlet size")).toBeNull();
    expect(screen.queryByText(/is earned/)).toBeNull();
    expect(screen.queryByRole("radio")).toBeNull();
  });
});
