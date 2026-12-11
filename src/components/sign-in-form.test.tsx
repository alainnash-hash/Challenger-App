import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { landingAfterSignIn, RESEND_SECONDS, SignInForm } from "./sign-in-form";

// /join: the welcome splash's Join or Log in, then the email, then the code in separate boxes
// (Evan via Nash, 7 Dec). Synthetic addresses and codes only.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const CODE = "12345678";
const ok = () => new Response("{}");
const joinAnswer = (outcome: string) => new Response(JSON.stringify({ outcome }), { headers: { "Content-Type": "application/json" } });
const boxes = () => screen.getAllByRole("textbox").filter((el) => el.classList.contains("code-box")) as HTMLInputElement[];
const typed = () => boxes().map((box) => box.value).join("");
const stubAssign = () => { const assign = vi.fn(); vi.stubGlobal("location", { ...window.location, assign }); return assign; };

async function reachCodeStep(fetch = vi.fn().mockResolvedValue(ok()), { join = true } = {}) {
  vi.stubGlobal("fetch", fetch);
  render(<SignInForm enabled />);
  fireEvent.click(screen.getByRole("button", { name: join ? "Join Summer Survivor" : "I’m already a member, log in" }));
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "MEMBER@EXAMPLE.TEST" } });
  fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
  await screen.findByRole("heading", { name: "Enter your code" });
  return fetch;
}
const paste = (box: HTMLInputElement, text: string) =>
  fireEvent.paste(box, { clipboardData: { getData: () => text } });

describe("screen 1: Join or log in (the bottom of the welcome splash)", () => {
  it("is two buttons and the terms line, and each opens the email screen", () => {
    vi.stubGlobal("fetch", vi.fn());
    const onStep = vi.fn();
    render(<SignInForm enabled joinLabel="Join AHP Rewards" onStep={onStep} />);
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual(["Join AHP Rewards", "I’m already a member, log in"]);
    expect(screen.getByText(/By continuing you agree/)).toBeTruthy();
    expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([["Terms", "/terms"], ["Privacy Policy", "/privacy"]]);
    fireEvent.click(screen.getByRole("button", { name: "Join AHP Rewards" }));
    expect(screen.getByRole("heading", { level: 1, name: "Your email" })).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: "Show me on the gym board & TV" }) as HTMLInputElement).checked).toBe(true);
    expect(onStep).toHaveBeenLastCalledWith("email");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(onStep).toHaveBeenLastCalledWith("start");
    fireEvent.click(screen.getByRole("button", { name: "I’m already a member, log in" }));
    expect(screen.getByRole("heading", { level: 1, name: "Sign in" })).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull(); // logging in isn't joining
  });
  it("blocks everything and explains when sign-in isn't available", () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    render(<SignInForm enabled={false} />);
    for (const button of screen.getAllByRole("button")) expect(button.hasAttribute("disabled")).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("isn’t available yet");
    expect(fetch).not.toHaveBeenCalled();
  });
  it("starts on the email screen, with no Back, after a failed sign-in link", () => {
    vi.stubGlobal("fetch", vi.fn());
    render(<SignInForm enabled initialStep="email" />);
    expect(screen.getByLabelText("Email address")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });
});

describe("screen 2: email", () => {
  it("requests a code for the normalized address without confirming the address exists", async () => {
    const fetch = await reachCodeStep();
    expect(fetch.mock.calls[0]?.[0]).toBe("/api/auth/email");
    expect(fetch.mock.calls[0]?.[1].body).toBe('{"email":"member@example.test"}');
    expect(screen.getByRole("status").textContent).toContain("If this address is registered");
  });
  it("shows a safe retry when requesting a code is unavailable", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("fixture-private-message", { status: 503 })));
    render(<SignInForm enabled initialStep="email" />);
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "member@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).not.toContain("fixture-private");
    expect(screen.getByRole("button", { name: "Email me a code" }).hasAttribute("disabled")).toBe(false);
  });
  it("checks a previous code for the same email after a rate limit without requesting a new one", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(new Response("fixture-private-message", { status: 429 })).mockResolvedValueOnce(ok());
    vi.stubGlobal("fetch", fetch);
    const assign = stubAssign();
    render(<SignInForm enabled initialStep="email" />);
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "MEMBER@EXAMPLE.TEST" } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
    const recovery = await screen.findByRole("button", { name: "Enter an existing code" });
    expect(screen.getByRole("alert").textContent).toBe("Please wait before requesting another code.");
    expect(screen.getByRole("button", { name: /Try again in/ })).toHaveProperty("disabled", true);
    fireEvent.submit(screen.getByLabelText("Email address").closest("form")!);
    expect(fetch).toHaveBeenCalledOnce();
    fireEvent.click(recovery);
    expect(screen.getByText("Use the latest code from your email.")).toBeTruthy();
    expect(document.activeElement).toBe(boxes()[0]);
    paste(boxes()[0]!, CODE);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/account"));
    expect(fetch.mock.calls.map(([route]) => route)).toEqual(["/api/auth/email", "/api/auth/verify"]);
    expect(fetch.mock.calls[1]?.[1].body).toBe(JSON.stringify({ email: "member@example.test", code: CODE }));
  });
  // Nash, 10 Dec ("yes"): an email the gym doesn't have is told so, instead of waiting for a code that never comes.
  it("says plainly when the gym has no such email and stays on the email step", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "fixture-server-words" }), { status: 404 })));
    render(<SignInForm enabled initialStep="email" />);
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "stranger@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("We can’t find that email at AHP. Use the email you gave the gym, or ask at the desk.");
    expect(screen.getByLabelText("Email address")).toHaveProperty("value", "stranger@example.test");
    expect(screen.queryByRole("button", { name: "Enter an existing code" })).toBeNull();
    expect(screen.getByRole("button", { name: "Email me a code" })).toHaveProperty("disabled", false);
  });
  it("clears the recovery prompt when the member corrects the email address", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 429 })));
    render(<SignInForm enabled initialStep="email" />);
    const email = screen.getByLabelText("Email address");
    fireEvent.change(email, { target: { value: "member@example.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
    await screen.findByRole("button", { name: "Enter an existing code" });
    fireEvent.change(email, { target: { value: "other@example.test" } });
    expect(screen.queryByRole("button", { name: "Enter an existing code" })).toBeNull();
    expect(screen.getByRole("button", { name: "Email me a code" })).toHaveProperty("disabled", false);
  });
  it("prevents double submissions and handles network failure", async () => {
    let reject!: (error: Error) => void;
    const fetch = vi.fn().mockReturnValue(new Promise((_, fail) => { reject = fail; }));
    vi.stubGlobal("fetch", fetch);
    render(<SignInForm enabled initialStep="email" />);
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "member@example.test" } });
    const form = screen.getByLabelText("Email address").closest("form")!;
    fireEvent.submit(form); fireEvent.submit(form);
    expect(fetch).toHaveBeenCalledOnce();
    reject(new Error("fixture-private-network"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("couldn’t connect"));
  });
});

describe("screen 3: the code in separate boxes", () => {
  it("shows one labelled group of 8 boxes; the first offers the phone's one-time code", async () => {
    await reachCodeStep();
    const group = screen.getByRole("group", { name: "Sign-in code (8 digits)" });
    expect(boxes()).toHaveLength(8);
    expect(group.contains(boxes()[0]!)).toBe(true);
    boxes().forEach((box, i) => {
      expect(box.getAttribute("aria-label")).toBe(`Digit ${i + 1} of 8`);
      expect(box.getAttribute("inputmode")).toBe("numeric");
      expect(box.getAttribute("autocomplete")).toBe(i === 0 ? "one-time-code" : "off");
    });
    expect(document.activeElement).toBe(boxes()[0]);
  });
  it("moves on as digits are typed, ignores letters, and Backspace on an empty box goes back", async () => {
    await reachCodeStep();
    fireEvent.change(boxes()[0]!, { target: { value: "1" } });
    fireEvent.change(boxes()[1]!, { target: { value: "x" } });
    fireEvent.change(boxes()[1]!, { target: { value: "2" } });
    expect(typed()).toBe("12");
    expect(document.activeElement).toBe(boxes()[2]);
    fireEvent.keyDown(boxes()[2]!, { key: "Backspace" });
    expect(typed()).toBe("1");
    expect(document.activeElement).toBe(boxes()[1]);
    fireEvent.keyDown(boxes()[1]!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(boxes()[0]);
  });
  it("a pasted code fills every box and signs in by itself, once", async () => {
    const fetch = await reachCodeStep(vi.fn().mockResolvedValueOnce(ok()).mockResolvedValueOnce(ok()).mockResolvedValueOnce(joinAnswer("joined")));
    const assign = stubAssign();
    paste(boxes()[3]!, " 1234 5678 ");
    expect(typed()).toBe(CODE);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/?survivor=joined"));
    expect(fetch.mock.calls[1]?.[0]).toBe("/api/auth/verify");
    expect(fetch.mock.calls[1]?.[1].body).toBe(`{"email":"member@example.test","code":"${CODE}"}`);
    expect(fetch.mock.calls.filter(([url]) => url === "/api/auth/verify")).toHaveLength(1);
  });
  it("the phone's autofill (the whole code in the first box) fills every box", async () => {
    await reachCodeStep(vi.fn().mockResolvedValueOnce(ok()).mockResolvedValueOnce(ok()).mockResolvedValueOnce(joinAnswer("already")));
    const assign = stubAssign();
    fireEvent.change(boxes()[0]!, { target: { value: CODE } });
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/?survivor=joined"));
  });
  it("the last digit typed submits by itself", async () => {
    const fetch = await reachCodeStep(vi.fn().mockResolvedValueOnce(ok()).mockResolvedValueOnce(new Response("x", { status: 400 })));
    for (const [i, digit] of [...CODE].entries()) fireEvent.change(boxes()[i]!, { target: { value: digit } });
    await screen.findByRole("alert");
    expect(fetch.mock.calls[1]?.[0]).toBe("/api/auth/verify");
  });
  it.each([
    [400, "didn’t work"],
    [429, "Too many tries"],
    [503, "unavailable"],
  ])("explains a %s plainly, clears the boxes and goes back to the first", async (status, text) => {
    await reachCodeStep(vi.fn().mockResolvedValueOnce(ok()).mockResolvedValueOnce(new Response("fixture-private-message", { status })));
    paste(boxes()[0]!, CODE);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(text);
    expect(alert.textContent).not.toContain("fixture-private");
    expect(typed()).toBe("");
    await waitFor(() => expect(document.activeElement).toBe(boxes()[0]));
    expect(screen.getByRole("group").getAttribute("aria-describedby")).toBe("sign-in-code-error");
    expect(boxes()[0]!.getAttribute("aria-invalid")).toBe("true");
  });
  it("the Join button needs all 8 digits", async () => {
    await reachCodeStep();
    expect(screen.getByRole("button", { name: "Join" }).hasAttribute("disabled")).toBe(true);
    fireEvent.change(boxes()[0]!, { target: { value: "1234567" } });
    expect(screen.getByRole("button", { name: "Join" }).hasAttribute("disabled")).toBe(true);
  });
  it("Resend code waits out the cooldown, then sends to the same address", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const fetch = await reachCodeStep();
    expect(screen.getByRole("button", { name: "Resend code in 1:00" }).hasAttribute("disabled")).toBe(true);
    // One tick more than the cooldown: the first second starts part-way through.
    for (let i = 0; i <= RESEND_SECONDS; i += 1) await act(async () => { vi.advanceTimersByTime(1000); });
    fireEvent.click(screen.getByRole("button", { name: "Resend code" }));
    await screen.findByText("A new code is on its way.");
    expect(fetch.mock.calls[1]?.[1].body).toBe('{"email":"member@example.test"}');
    expect(screen.getByRole("button", { name: /Resend code in/ }).hasAttribute("disabled")).toBe(true);
  });
  it("a resend refused by the limit says so", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await reachCodeStep(vi.fn().mockResolvedValueOnce(ok()).mockResolvedValueOnce(new Response("x", { status: 429 })));
    // One tick more than the cooldown: the first second starts part-way through.
    for (let i = 0; i <= RESEND_SECONDS; i += 1) await act(async () => { vi.advanceTimersByTime(1000); });
    fireEvent.click(screen.getByRole("button", { name: "Resend code" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Please wait");
  });
  it("Use another email goes back to the email screen, empty", async () => {
    await reachCodeStep();
    fireEvent.click(screen.getByRole("button", { name: "Use another email" }));
    expect((screen.getByLabelText("Email address") as HTMLInputElement).value).toBe("");
  });
});

describe("after the code: join, then land", () => {
  it("joining: a linked, current member joins the season and lands on Home with You're in", async () => {
    const fetch = await reachCodeStep(vi.fn().mockResolvedValueOnce(ok()).mockResolvedValueOnce(ok()).mockResolvedValueOnce(joinAnswer("joined")));
    const assign = stubAssign();
    paste(boxes()[0]!, CODE);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/?survivor=joined"));
    const [url, init] = fetch.mock.calls[2]!;
    expect(url).toBe("/api/survivor/join");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ Accept: "application/json" });
    expect(init.body).toBeInstanceOf(FormData);
  });
  it("just signing in never joins, and lands on Account as before", async () => {
    const fetch = await reachCodeStep(vi.fn().mockResolvedValue(ok()), { join: false });
    const assign = stubAssign();
    paste(boxes()[0]!, CODE);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/account"));
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/api/auth/email", "/api/auth/verify"]);
    expect(screen.queryByRole("button", { name: "Join" })).toBeNull();
  });
  it.each([
    ["joined", "/?survivor=joined"],
    ["already", "/?survivor=joined"],
    ["not_linked", "/account"],
    ["not_running", "/?survivor=not_running"],
    ["not_current", "/?survivor=not_current"],
    ["signed_out", "/account"],
    ["unavailable", "/account"],
    ["limited", "/account"],
  ])("a join answer of %s lands on %s", async (outcome, to) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(joinAnswer(outcome)));
    expect(await landingAfterSignIn(true)).toBe(to);
  });
  it("sends the board tick with the join: ticked by default, or not", async () => {
    const fetch = vi.fn().mockResolvedValue(joinAnswer("joined"));
    vi.stubGlobal("fetch", fetch);
    await landingAfterSignIn(true);
    let body = fetch.mock.calls[0]![1].body as FormData;
    expect([body.get("board_asked"), body.get("board")]).toEqual(["1", "1"]);
    await landingAfterSignIn(true, false);
    body = fetch.mock.calls[1]![1].body as FormData;
    expect([body.get("board_asked"), body.get("board")]).toEqual(["1", null]);
  });
  // A first sign-in isn't linked yet when the code goes in: the page links them, then joins again, so scanning the
  // QR is all it takes (Nash, 10 Dec: "automatic they scan and get in").
  it("not linked yet: links, joins again with the same board tick, and lands on Home with You're in", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(joinAnswer("not_linked")).mockResolvedValueOnce(joinAnswer("linked")).mockResolvedValueOnce(joinAnswer("joined"));
    vi.stubGlobal("fetch", fetch);
    expect(await landingAfterSignIn(true, false)).toBe("/?survivor=joined");
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/api/survivor/join", "/api/account/link", "/api/survivor/join"]);
    expect(fetch.mock.calls[1]![1]).toMatchObject({ method: "POST", headers: { Accept: "application/json" } });
    const again = fetch.mock.calls[2]![1].body as FormData;
    expect([again.get("board_asked"), again.get("board")]).toEqual(["1", null]);
  });
  it("not linked and the link can't be made: Account with the reason (reception cases)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(joinAnswer("not_linked")).mockResolvedValueOnce(joinAnswer("several")));
    expect(await landingAfterSignIn(true)).toBe("/account?link=several");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(joinAnswer("not_linked")).mockRejectedValueOnce(new Error("offline")));
    expect(await landingAfterSignIn(true)).toBe("/account");
  });
  it("a join that fails to answer lands on Account (the Join button on Home stays)", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    expect(await landingAfterSignIn(true)).toBe("/account");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("not json", { status: 503 })));
    expect(await landingAfterSignIn(true)).toBe("/account");
  });
});
