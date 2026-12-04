import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TiltCard } from "./tilt-card";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

function orientation(beta: number, gamma: number) {
  const event = new Event("deviceorientation") as Event & { beta: number; gamma: number };
  Object.assign(event, { beta, gamma });
  return event;
}

describe("tilting with the phone", () => {
  it("on an iPhone, asks with a tap, then follows the phone from the angle it's held at", async () => {
    const requestPermission = vi.fn().mockResolvedValue("granted");
    vi.stubGlobal("DeviceOrientationEvent", Object.assign(function DeviceOrientationEvent() {}, { requestPermission }));
    render(<TiltCard device aria-label="Summer Survivor">card</TiltCard>);
    const ask = screen.getByRole("button", { name: "Tilt the card with your phone" });
    await act(async () => { fireEvent.click(ask); });
    expect(requestPermission).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "Tilt the card with your phone" })).toBeNull();
    const card = screen.getByRole("region", { name: "Summer Survivor" });
    await act(async () => {
      window.dispatchEvent(orientation(45, 0));
      window.dispatchEvent(orientation(55, 10));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    });
    expect(card.dataset.tilting).toBe("");
    expect(card.style.getPropertyValue("--tilt-y")).not.toBe("");
  });
  it("on Android, follows at once with no button", async () => {
    vi.stubGlobal("DeviceOrientationEvent", function DeviceOrientationEvent() {});
    render(<TiltCard device aria-label="Summer Survivor">card</TiltCard>);
    expect(screen.queryByRole("button")).toBeNull();
    await act(async () => {
      window.dispatchEvent(orientation(40, 0));
      window.dispatchEvent(orientation(40, 15));
      await new Promise((resolve) => requestAnimationFrame(() => resolve(null)));
    });
    expect(screen.getByRole("region", { name: "Summer Survivor" }).dataset.tilting).toBe("");
  });
  it("never moves with reduced motion, and other cards never ask", () => {
    vi.stubGlobal("DeviceOrientationEvent", Object.assign(function DeviceOrientationEvent() {}, { requestPermission: vi.fn() }));
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), addEventListener() {}, removeEventListener() {} }));
    render(<TiltCard device aria-label="Summer Survivor">card</TiltCard>);
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    vi.unstubAllGlobals();
    vi.stubGlobal("DeviceOrientationEvent", Object.assign(function DeviceOrientationEvent() {}, { requestPermission: vi.fn() }));
    render(<TiltCard aria-label="Streak">card</TiltCard>);
    expect(screen.queryByRole("button")).toBeNull();
  });
});
