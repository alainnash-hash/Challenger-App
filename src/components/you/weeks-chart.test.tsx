import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { WeeksChart } from "./weeks-chart";

// QA, 11 Dec: on a desktop the chart's words were inside the SVG and scaled up with it, to twice their size. They are
// page text beside it now, so CSS keeps them at 10px whatever the card's width.
afterEach(cleanup);
const weeks = Array.from({ length: 12 }, (_, i) => ({
  start: new Date(Date.UTC(2026, 8, 21 + 7 * i)).toISOString().slice(0, 10),
  sessions: i % 4, bar: i === 11 ? "current" as const : i % 4 >= 3 ? "completed" as const : "missed" as const,
}));

describe("Past 12 weeks chart", () => {
  it("keeps its words out of the SVG: the target over the line, the first week and This week underneath", () => {
    const { container } = render(<WeeksChart weeks={weeks} target={3} />);
    const svg = container.querySelector(".you-chart svg")!;
    expect(svg.querySelector("text")).toBeNull();
    const labels = [...container.querySelectorAll(".you-chart-label")].map((label) => label.textContent);
    expect(labels).toEqual(["Target 3", "21 Sept", "This week"]);
    container.querySelectorAll(".you-chart-label").forEach((label) => expect(label.closest("svg")).toBeNull());
    // The target's words sit at the dashed line's height, as a share of the chart's height.
    const line = svg.querySelector("line")!;
    const [, , , height] = svg.getAttribute("viewBox")!.split(" ").map(Number);
    const bottom = parseFloat((container.querySelector(".you-chart-target") as HTMLElement).style.bottom);
    expect(bottom).toBeCloseTo(((height! - Number(line.getAttribute("y1"))) / height!) * 100, 2);
  });
});
