import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SignInForm } from "./sign-in-form";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function reachCodeStep(fetch = vi.fn().mockResolvedValue(new Response("{}"))) {
  vi.stubGlobal("fetch", fetch);
  render(<SignInForm enabled />);
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "MEMBER@EXAMPLE.TEST" } });
  fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
  await screen.findByRole("heading", { name: "Enter your code" });
  return fetch;
}

describe("sign-in form", () => {
  it("blocks delivery and explains unavailability when disabled", () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    render(<SignInForm enabled={false} />);
    expect(screen.getByRole("button").hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("isn’t available yet");
    fireEvent.submit(screen.getByRole("button").closest("form")!);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("requests a code for the normalized address without confirming the address exists", async () => {
    const fetch = await reachCodeStep();
    expect(fetch.mock.calls[0]?.[0]).toBe("/api/auth/email");
    expect(fetch.mock.calls[0]?.[1].body).toBe('{"email":"member@example.test"}');
    expect(screen.getByRole("status").textContent).toContain("If this address is registered");
    expect(screen.getByLabelText("Sign-in code").getAttribute("autocomplete")).toBe("one-time-code");
  });
  it("checks the code with the same address and opens the account on success", async () => {
    const fetch = await reachCodeStep();
    fireEvent.change(screen.getByLabelText("Sign-in code"), { target: { value: "123 456" } });
    // A full page load, so no previous member's cached pages can show (shared phones).
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/account"));
    expect(fetch.mock.calls[1]?.[0]).toBe("/api/auth/verify");
    expect(fetch.mock.calls[1]?.[1].body).toBe('{"email":"member@example.test","code":"123456"}');
  });
  it("rejects a malformed code without contacting the server", async () => {
    const fetch = await reachCodeStep();
    fireEvent.change(screen.getByLabelText("Sign-in code"), { target: { value: "12ab" } });
    fireEvent.submit(screen.getByLabelText("Sign-in code").closest("form")!);
    expect((await screen.findByRole("alert")).textContent).toContain("code from your email");
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it.each([
    [400, "didn’t work"],
    [429, "Too many tries"],
    [503, "unavailable"],
  ])("explains a %s from code checking without exposing server text", async (status, text) => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response("{}")).mockResolvedValueOnce(new Response("fixture-private-message", { status }));
    await reachCodeStep(fetch);
    fireEvent.change(screen.getByLabelText("Sign-in code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(text);
    expect(alert.textContent).not.toContain("fixture-private");
    expect(screen.getByRole("button", { name: "Sign in" }).hasAttribute("disabled")).toBe(false);
  });
  it("sends a new code to the same address, or starts again with another", async () => {
    const fetch = await reachCodeStep();
    fireEvent.click(screen.getByRole("button", { name: "Send a new code" }));
    await screen.findByText("A new code is on its way.");
    expect(fetch.mock.calls[1]?.[1].body).toBe('{"email":"member@example.test"}');
    fireEvent.click(screen.getByRole("button", { name: "Use another email" }));
    expect((screen.getByLabelText("Email address") as HTMLInputElement).value).toBe("");
  });
  it.each([429, 503])("shows a safe retry when requesting a code fails (%s)", async (status) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("fixture-private-message", { status })));
    render(<SignInForm enabled />);
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "member@example.test" } });
    fireEvent.click(screen.getByRole("button"));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("fixture-private");
    expect(screen.getByRole("button").hasAttribute("disabled")).toBe(false);
  });
  it("prevents double submissions and handles network failure", async () => {
    let reject!: (error: Error) => void;
    const fetch = vi.fn().mockReturnValue(new Promise((_, fail) => { reject = fail; }));
    vi.stubGlobal("fetch", fetch);
    render(<SignInForm enabled />);
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "member@example.test" } });
    const form = screen.getByRole("button").closest("form")!;
    fireEvent.submit(form); fireEvent.submit(form);
    expect(fetch).toHaveBeenCalledOnce();
    reject(new Error("fixture-private-network"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("couldn’t connect"));
  });
});
