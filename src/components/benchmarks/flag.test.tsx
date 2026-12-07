// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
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

  it("is on the page when the page says so", () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    render(<MissionsDashboard data={data} benchmarks />);
    expect(screen.getByRole("heading", { name: "Summer benchmark" })).toBeTruthy();
  });

  it("is never shown without a linked member's progress, even when on", () => {
    render(<MissionsDashboard benchmarks />);
    expect(screen.queryByRole("heading", { name: "Summer benchmark" })).toBeNull();
  });
});
