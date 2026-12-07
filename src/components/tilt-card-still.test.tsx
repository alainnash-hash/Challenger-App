import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { TiltCard } from "./tilt-card";

afterEach(cleanup);

// Nash, 7 Dec: "always check for dead clicks". A card with nothing to tap stays still.
describe("TiltCard still", () => {
  it("a still card is a plain section: no tilt class, so it never moves under a finger", () => {
    render(<TiltCard still className="missions-card" aria-label="Placeholder">Soon</TiltCard>);
    const card = screen.getByRole("region", { name: "Placeholder" });
    expect(card.className).toBe("missions-card");
  });
  it("a card with something to do still tilts", () => {
    render(<TiltCard className="missions-card" aria-label="Live">Go</TiltCard>);
    expect(screen.getByRole("region", { name: "Live" }).className).toBe("tilt-card missions-card");
  });
});
