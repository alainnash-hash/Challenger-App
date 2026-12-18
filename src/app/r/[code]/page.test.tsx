import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

// The page a friend lands on when they scan a member's code (Bring a friend v2, 17 Dec).
const mocks = vi.hoisted(() => ({ target: vi.fn(), limit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-real-ip": "203.0.113.7" }) }));
vi.mock("@/lib/security/rate-limit", () => ({ takeRateLimit: mocks.limit, clientAddress: (r: Request) => r.headers.get("x-real-ip") ?? "unknown" }));
vi.mock("@/lib/admin/store", () => ({ adminStore: () => ({ referralTarget: mocks.target }) }));
import InvitePage, { metadata } from "./page";
beforeEach(() => { mocks.limit.mockResolvedValue("ok"); });
afterEach(() => { cleanup(); vi.resetAllMocks(); vi.unstubAllGlobals(); });

const open = async (code = "abcdefgh") => render(await InvitePage({ params: Promise.resolve({ code }) }));

describe("the friend's invite page", () => {
  it("says who invited them and asks for their details and their OK", async () => {
    mocks.target.mockResolvedValue({ firstName: "Sam" });
    await open();
    expect(mocks.target).toHaveBeenCalledWith("ABCDEFGH");
    expect(screen.getByRole("heading", { level: 1, name: "Sam invited you to train at Asset Health & Performance." })).toBeTruthy();
    for (const label of ["First name", "Last name", "Email", "Mobile"]) expect(screen.getByLabelText(label)).toBeTruthy();
    expect((screen.getByLabelText("Asset can contact me about joining.") as HTMLInputElement).required).toBe(true);
    expect(screen.getByRole("link", { name: "Privacy Policy" }).getAttribute("href")).toBe("/privacy");
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  // Review, 18 Dec: the gym may have no first name for the member; the link still works.
  it("says a friend invited them when the member's first name isn't known", async () => {
    mocks.target.mockResolvedValue({ firstName: null });
    await open();
    expect(screen.getByRole("heading", { level: 1, name: "A friend invited you to train at Asset Health & Performance." })).toBeTruthy();
    expect(screen.getByLabelText("First name")).toBeTruthy();
  });

  it.each([null, undefined])("says the link isn't valid for an unknown code or while it's switched off (%j)", async (value) => {
    mocks.target.mockResolvedValue(value);
    await open();
    expect(screen.getByRole("heading", { level: 1, name: "This invite link isn't valid" })).toBeTruthy();
    expect(screen.queryByLabelText("Email")).toBeNull();
  });

  it("says the link isn't valid for a code that can't be one, without asking the database", async () => {
    await open("../../etc");
    expect(screen.getByRole("heading", { level: 1, name: "This invite link isn't valid" })).toBeTruthy();
    expect(mocks.target).not.toHaveBeenCalled();
  });

  it("limits how many links one address can look up, so codes can't be guessed", async () => {
    mocks.target.mockResolvedValue({ firstName: "Sam" });
    await open();
    expect(mocks.limit).toHaveBeenCalledWith("referral-invite-view", "203.0.113.7", 60, 3600);
    cleanup();
    mocks.limit.mockResolvedValue("limited");
    await open();
    expect(screen.getByRole("heading", { level: 1, name: "This page can’t load right now" })).toBeTruthy();
    expect(mocks.target).toHaveBeenCalledTimes(1);
  });

  it("thanks the friend once sent", async () => {
    mocks.target.mockResolvedValue({ firstName: "Sam" });
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    await open();
    fireEvent.change(screen.getByLabelText("First name"), { target: { value: "Alex" } });
    fireEvent.change(screen.getByLabelText("Last name"), { target: { value: "Ng" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "alex@example.com" } });
    fireEvent.change(screen.getByLabelText("Mobile"), { target: { value: "0412 345 678" } });
    fireEvent.click(screen.getByLabelText("Asset can contact me about joining."));
    fireEvent.submit(screen.getByRole("form", { name: "Your details" }));
    await waitFor(() => expect(screen.getByText("Thanks, Alex. Someone from Asset will be in touch about joining.")).toBeTruthy());
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe("/api/referral-invite");
    expect(JSON.parse(init.body)).toEqual({ code: "ABCDEFGH", firstName: "Alex", lastName: "Ng", email: "alex@example.com", mobile: "0412 345 678", consent: true, website: "" });
  });

  it("says what to fix when the mobile isn't Australian", async () => {
    mocks.target.mockResolvedValue({ firstName: "Sam" });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "invalid", field: "mobile" }), { status: 400 })));
    await open();
    fireEvent.submit(screen.getByRole("form", { name: "Your details" }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("Enter an Australian mobile number."));
  });
});
