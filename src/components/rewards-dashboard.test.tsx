import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
// The singlet size form posts in the background and refreshes the page.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
import { homeDashboardSchema } from "@/lib/domain/home";
import { PrizesView } from "./prizes-view";
import { RewardsDashboard } from "./rewards-dashboard";

afterEach(cleanup);

// Filled states are local fixtures; the public Rewards route never supplies them.
const fixture = { points: 1240, weeklyStreak: 6, milestones: [], ready: [], shop: [] };
const season = homeDashboardSchema.parse({
  weeklyStreak: 6, points: 1240, core: null,
  season: { label: "Summer season", name: "Summer Survivor", week: 2, weeks: 6, sessions: 9, target: 20, points: 285, targetPoints: 600, reward: "Survivor singlet",
    joined: true, running: true, startsOn: "2026-12-07", weekOneOn: "2026-12-07", endsOn: "2027-01-17", lapsed: false, mission: null, share: { points: 10, claimed: false } },
}).season!;
const facts = { prizeText: "Top 5 at the end win an AHP duffle bag with goodies. An extra prize for the highest total will be announced.", weeklyBonus: [100, 60, 30], visitPoints: 10, recoveryPoints: 15 };
const rewardsTab = (place: { optedIn: boolean; rank: number | null } | null, data: object = fixture) =>
  render(<RewardsDashboard data={data}><PrizesView season={season} facts={facts} place={place} /></RewardsDashboard>);

// Nash, 7 Dec, for the client: "change it to like a progress bar but remove the 4 and 8
// weeks reward. and lets just show the how to get the singlet and the goodies".
describe("Rewards tab: the singlet and the goodies", () => {
  it("shows the balance, the singlet photo and both progress bars, with how to earn it", () => {
    rewardsTab({ optedIn: true, rank: 6 });
    expect(screen.getByLabelText("1,240 points")).toBeTruthy();
    cleanup();
    // Nash, 23 Dec: in a season the balance is the season total, and says so.
    render(<RewardsDashboard data={{ ...fixture, points: 685, pointsScope: "season" }} />);
    expect(screen.getByLabelText("685 season points").textContent).toBe("685 season pts");
    cleanup();
    rewardsTab({ optedIn: true, rank: 6 });
    expect(screen.getByRole("img", { name: "AHP Survivor singlet" }).getAttribute("src")).toContain("singlet.webp");
    expect(screen.getByRole("progressbar", { name: "Your sessions" }).getAttribute("aria-valuetext")).toBe("9 of 20 sessions");
    expect(screen.getByRole("progressbar", { name: "Your points" }).getAttribute("aria-valuetext")).toBe("285 of 600 points");
    expect(screen.getByText(/by Sun,? 17 Jan\. Everyone who makes it gets one\./)).toBeTruthy();
    const earn = screen.getByRole("heading", { name: "How to earn it" }).nextElementSibling!;
    expect(earn.textContent).toContain("+10 each day you check in, +15 more on a recovery day");
    expect(earn.textContent).toContain("+10 a week for a story tagging @assethp");
    expect(earn.textContent).toContain("1st +100, 2nd +60, 3rd +30 bonus points");
  });
  it("has no streak track, next reward or points shop any more", () => {
    rewardsTab({ optedIn: true, rank: 6 });
    expect(screen.queryByText(/week streak/)).toBeNull();
    expect(screen.queryByText("Next reward")).toBeNull();
    expect(screen.queryByText(/Points shop|Reward coming soon|Guaranteed rewards/)).toBeNull();
  });
  it("the goodies say where the member stands, or ask them onto the board", () => {
    rewardsTab({ optedIn: true, rank: 6 });
    const goodies = screen.getByRole("region", { name: "The goodies" });
    expect(goodies.textContent).toContain("AHP duffle bag with goodies");
    expect(goodies.textContent).toContain("You’re 6th on the board right now.");
    cleanup();
    rewardsTab({ optedIn: true, rank: 3 });
    expect(screen.getByText(/You’re in the top 5 right now: 3rd\./)).toBeTruthy();
    cleanup();
    rewardsTab({ optedIn: false, rank: null });
    expect(screen.getByRole("link", { name: "Show me on the board to compete" }).getAttribute("href")).toBe("/community?tab=board");
    // The board explains what it leaves out; Rewards doesn't repeat it (Nash, 8 Dec: "if no need dont add").
    expect(screen.queryByText(/count only for you/)).toBeNull();
  });
  it("shows nothing to collect at reception, even if a gym goal reward is passed (Nash, 7 Dec: not in the PDF)", () => {
    rewardsTab(null, { ...fixture, ready: [{ reward: "a free recovery session", why: "November gym goal" }] });
    expect(screen.queryByRole("region", { name: "Ready to collect" })).toBeNull();
    expect(screen.queryByText(/recovery session/i)).toBeNull();
  });
  it("shows unavailable totals and nothing invented before linking", () => {
    render(<RewardsDashboard><p>season</p></RewardsDashboard>);
    expect(screen.getByLabelText("Points unavailable").textContent).toBe("— pts");
    expect(screen.getByText(/once your gym membership is linked/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open your account" }).getAttribute("href")).toBe("/account");
    expect(screen.queryByText("season")).toBeNull();
  });
  it("discards invalid data and hides stale values while loading or failing", () => {
    const { rerender } = render(<RewardsDashboard data={{ ...fixture, points: "lots" }} />);
    expect(screen.getByRole("alert").textContent).toContain("couldn’t load");
    rerender(<RewardsDashboard state="loading" data={fixture} />);
    expect(screen.getByRole("status").textContent).toBe("Loading your rewards…");
    expect(screen.queryByText("1,240 pts")).toBeNull();
  });
});

describe("Rewards tab: the singlet size pre-order", () => {
  it("asks anyone in Survivor for a size, well before the target (9 of 20 sessions)", () => {
    rewardsTab(null);
    expect(screen.getByText("Lock in your singlet size")).toBeTruthy();
    expect(screen.getAllByRole("radio")).toHaveLength(13);
    expect(screen.getByRole("button", { name: "Lock in my size" })).toBeTruthy();
    expect(screen.queryByText(/You made it/)).toBeNull();
  });

  it("shows the saved size with the cut-off date, or locked after it", () => {
    const withSize = (extra: object) => render(<RewardsDashboard data={fixture}><PrizesView season={{ ...season, singletSize: "womens-m", ...extra }} facts={facts} place={null} /></RewardsDashboard>);
    withSize({ singletOrderBy: "2027-01-10", singletLocked: false });
    expect(screen.getByText("Women’s M").closest("p")?.textContent).toContain("Your size: Women’s M");
    expect(screen.getByText("(until Sun 10 Jan)")).toBeTruthy();
    cleanup();
    withSize({ singletOrderBy: "2027-01-10", singletLocked: true });
    expect(screen.getByText("locked for ordering")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Change" })).toBeNull();
  });

  it("tells a member who hasn't joined to join, instead of showing sizes", () => {
    render(<RewardsDashboard data={fixture}><PrizesView season={{ ...season, joined: false }} facts={facts} place={null} /></RewardsDashboard>);
    expect(screen.getByText("Join Summer Survivor to lock in a size.")).toBeTruthy();
    expect(screen.queryByRole("radio")).toBeNull();
  });
});

// Staff "use app, never compete" (Nash, 8 Dec), but they pick a singlet size like anyone joined
// (Nash, 8 Dec: "just let them pick we just remove them from the dashboard list for just members").
describe("a coach on the Rewards tab", () => {
  it("picks a singlet size with no target to hit, and never ranks for the goodies", () => {
    render(<RewardsDashboard data={fixture}><PrizesView season={{ ...season, coach: true }} facts={facts} place={{ optedIn: false, rank: null }} /></RewardsDashboard>);
    expect(screen.getAllByRole("radio").length).toBe(13);
    expect(screen.getByRole("button", { name: "Lock in my size" })).toBeTruthy();
    expect(screen.queryByText(/Hit .* by |Everyone who makes it|Earn it by/)).toBeNull();
    expect(screen.getByText(/You can change it until/)).toBeTruthy();
    expect(screen.queryByRole("progressbar", { name: "Your sessions" })).toBeNull();
    expect(screen.queryByText(/don’t get the singlet/)).toBeNull();
    expect(screen.queryByText(/you made it/i)).toBeNull();
    expect(screen.getByText("Staff don’t rank for the goodies.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Show me on the board to compete" })).toBeNull();
  });
});

// Bring a friend v2 (Nash, 17 Dec: +200 when an invited friend joins) and Welcome back (Nash, 15 Dec: +30 after 14+ days away).
describe("Rewards tab: bring a friend and welcome back", () => {
  it("lists both ways to earn when the gym has set them, and neither names a prize for joining", () => {
    render(<RewardsDashboard data={fixture}><PrizesView season={season} facts={{ ...facts, referralJoinPoints: 200, comebackPoints: 30, comebackDays: 14 }} place={null} /></RewardsDashboard>);
    const text = document.body.textContent ?? "";
    expect(text).toContain("Bring a friend+200 when a friend you invite signs up.");
    expect(text).toContain("Welcome back+30 for your first visit after 14+ days away.");
  });
  it("leaves them out when the settings can't be read", () => {
    rewardsTab(null);
    expect(screen.queryByText("Bring a friend")).toBeNull();
    expect(screen.queryByText("Welcome back")).toBeNull();
  });
});
