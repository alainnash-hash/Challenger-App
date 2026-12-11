import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CommunityFeed } from "./community-feed";
import { HomeDashboard } from "./home-dashboard";
import { MissionsDashboard } from "./missions-dashboard";
import { RewardsDashboard } from "./rewards-dashboard";
import { YouProfile } from "./you/you-profile";

// QA, 11 Dec: the pages said "Please try again" with nothing to tap. Now a real Try again reads the page again.
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
afterEach(() => { cleanup(); refresh.mockClear(); });

describe.each([
  ["Home", () => <HomeDashboard state="error" />],
  ["Missions", () => <MissionsDashboard state="error" />],
  ["Rewards", () => <RewardsDashboard state="error" />],
  ["Community", () => <CommunityFeed state="error" now={Date.parse("2026-12-11T00:00:00Z")} />],
  ["You", () => <YouProfile state="error" />],
])("%s, when it didn't load", (_name, page) => {
  it("says so and offers Try again, which reads the page again", () => {
    render(page());
    expect(screen.getByRole("alert").textContent).toMatch(/Please try again\.$/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe("a member who isn't linked yet", () => {
  it("is sent to their account, not offered Try again", () => {
    render(<MissionsDashboard />);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByRole("link", { name: "Open your account" }).getAttribute("href")).toBe("/account");
  });
});
