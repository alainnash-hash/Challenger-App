import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
import { ReferFriend } from "./refer-friend";

afterEach(cleanup);

// Bring a friend on Rewards (Nash, 15 Dec: "dont say what they win just ask evan"). Synthetic names and ids.
const rows = [
  { id: "a1", name: "Sam Lee", state: "named" as const, points: null },
  { id: "a2", name: "Alex Kim", state: "came_in" as const, points: 100 },
  { id: "a3", name: "Jo Park", state: "joined" as const, points: 100 },
];

describe("Bring a friend card", () => {
  it("posts a name to the refer action and says how many points a visit earns", () => {
    const { container } = render(<ReferFriend rows={[]} points={100} />);
    const form = container.querySelector("form");
    expect(form?.getAttribute("action")).toBe("/api/survivor/refer");
    expect(form?.getAttribute("method")).toBe("post");
    expect(screen.getByLabelText("Friend’s name").getAttribute("name")).toBe("name");
    expect(screen.getByRole("button", { name: "Add friend" })).toBeTruthy();
    expect(container.textContent).toContain("+100 points each time a friend you bring trains with us.");
    expect(container.querySelector("ul")).toBeNull();
  });
  it("shows each friend's step, and joining sends them to Evan without naming a prize", () => {
    const { container } = render(<ReferFriend rows={rows} points={100} />);
    const items = [...container.querySelectorAll("li")].map((li) => li.textContent);
    expect(items).toEqual(["Sam LeeWaiting to come in", "Alex KimTrained with us · +100", "Jo ParkJoined! Have a chat with Evan."]);
    expect(container.textContent).not.toMatch(/\$|free|month|discount|voucher|prize|win/i);
  });
  it("says the list can't be shown when it couldn't be read, and keeps the form", () => {
    const { container } = render(<ReferFriend rows={null} points={null} />);
    expect(container.textContent).toContain("Your friends can’t be shown right now.");
    expect(container.textContent).not.toContain("points each time");
    expect(container.querySelector("form")).toBeTruthy();
  });
});
