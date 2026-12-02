import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { SignInForm } from "./sign-in-form";
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("email sign-in form", () => {
  it("blocks delivery and explains unavailability when disabled", () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    render(<SignInForm enabled={false} />);
    expect(screen.getByRole("button").hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("isn’t available yet");
    fireEvent.submit(screen.getByRole("button").closest("form")!);
    expect(fetch).not.toHaveBeenCalled();
  });
  it("sends a normalized email then clears it and offers another address", async () => {
    const fetch = vi.fn().mockResolvedValue(new Response("{}")); vi.stubGlobal("fetch", fetch);
    render(<SignInForm enabled />);
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "MEMBER@EXAMPLE.TEST" } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));
    await screen.findByRole("heading", { name: "Check your email" });
    expect(fetch.mock.calls[0]?.[1].body).toBe('{"email":"member@example.test"}');
    fireEvent.click(screen.getByRole("button", { name: "Use another email" }));
    expect((screen.getByLabelText("Email address") as HTMLInputElement).value).toBe("");
  });
  it.each([429, 503])("shows a safe retry for failure %s", async (status) => {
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
