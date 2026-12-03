import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SwRegister } from "./sw-register";

const original = Object.getOwnPropertyDescriptor(navigator, "serviceWorker");
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  if (original) Object.defineProperty(navigator, "serviceWorker", original);
  else Reflect.deleteProperty(navigator, "serviceWorker");
});

describe("service worker registration", () => {
  it("registers the root worker in production", async () => {
    const register = vi.fn().mockResolvedValue({});
    Object.defineProperty(navigator, "serviceWorker", { value: { register }, configurable: true });
    vi.stubEnv("NODE_ENV", "production");

    render(<SwRegister />);
    await waitFor(() => expect(register).toHaveBeenCalledExactlyOnceWith("/sw.js?v=local"));
  });

  it("puts the build id in the worker URL", async () => {
    const register = vi.fn().mockResolvedValue({});
    Object.defineProperty(navigator, "serviceWorker", { value: { register }, configurable: true });
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_BUILD_ID", "abc123");

    render(<SwRegister />);
    await waitFor(() => expect(register).toHaveBeenCalledExactlyOnceWith("/sw.js?v=abc123"));
  });

  it("does not register in development", () => {
    const register = vi.fn();
    Object.defineProperty(navigator, "serviceWorker", { value: { register }, configurable: true });
    vi.stubEnv("NODE_ENV", "development");

    render(<SwRegister />);
    expect(register).not.toHaveBeenCalled();
  });

  it("renders safely when service workers are unsupported", () => {
    Reflect.deleteProperty(navigator, "serviceWorker");
    vi.stubEnv("NODE_ENV", "production");

    const { container } = render(<SwRegister />);
    expect(container.childElementCount).toBe(0);
  });

  it("handles registration failure without an unhandled rejection", async () => {
    const register = vi.fn().mockRejectedValue(new Error("fixture registration failure"));
    Object.defineProperty(navigator, "serviceWorker", { value: { register }, configurable: true });
    vi.stubEnv("NODE_ENV", "production");

    render(<SwRegister />);
    await waitFor(() => expect(register).toHaveBeenCalledTimes(1));
  });
});
