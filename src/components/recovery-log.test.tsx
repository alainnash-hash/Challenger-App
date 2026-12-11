import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RecoveryLog } from "./recovery-log";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

// "I used the recovery room today" on Home and the QR page (Nash, 8 and 11 Dec). The server is faked; the routes and
// the database rules have their own tests.
const answers: { status: number; body: unknown }[] = [];
const fetchMock = vi.fn(async () => {
  const next = answers.shift() ?? { status: 503, body: { error: "unavailable" } };
  return new Response(JSON.stringify(next.body), { status: next.status, headers: { "content-type": "application/json" } });
});
const sent = () => fetchMock.mock.calls.map((call) => {
  const [path, init] = call as unknown as [string, RequestInit];
  return [path, JSON.parse(String(init.body))];
});

beforeEach(() => { answers.length = 0; fetchMock.mockClear(); refresh.mockClear(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("RecoveryLog on Home", () => {
  it("one tap logs it (source app) and shows the points; Undo takes it back to the tap", async () => {
    answers.push({ status: 200, body: { result: "logged", points: 15 } }, { status: 200, body: { result: "removed" } });
    render(<RecoveryLog initial="open" source="app" look="home" />);
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "I used the recovery room today" }));
    await screen.findByRole("heading", { name: "Recovery room logged for today" });
    expect(screen.getByText("+15 points. Enjoy the recovery room.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo today’s recovery room log" }));
    await screen.findByRole("button", { name: "I used the recovery room today" });
    expect(sent()).toEqual([["/api/recovery/log", { source: "app" }], ["/api/recovery/undo", {}]]);
  });
  it("already logged today: shows it done with Undo, and nothing is sent until a tap", () => {
    render(<RecoveryLog initial="logged" source="app" look="home" />);
    expect(screen.getByRole("heading", { name: "Recovery room logged for today" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Undo today’s recovery room log" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "I used the recovery room today" })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  // QA, 11 Dec: Home's points, ring, day dots and the bonus card stayed stale after a log or an undo until a reload.
  it("refreshes the page's server data after a log and after an undo, and not after a failure", async () => {
    answers.push({ status: 503, body: { error: "unavailable" } }, { status: 200, body: { result: "logged", day: "2026-12-11", points: 25 } },
      { status: 200, body: { result: "removed", points: -25 } });
    render(<RecoveryLog initial="open" source="app" look="home" />);
    fireEvent.click(screen.getByRole("button", { name: "I used the recovery room today" }));
    await screen.findByRole("alert");
    expect(refresh).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "I used the recovery room today" }));
    await screen.findByRole("heading", { name: "Recovery room logged for today" });
    expect(refresh).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Undo today’s recovery room log" }));
    await screen.findByRole("button", { name: "I used the recovery room today" });
    expect(refresh).toHaveBeenCalledTimes(2);
  });
  it("a failure says so and leaves the tap there to try again; a refusal says why", async () => {
    answers.push({ status: 503, body: { error: "unavailable" } }, { status: 403, body: { error: "not_eligible" } });
    render(<RecoveryLog initial="open" source="app" look="home" />);
    fireEvent.click(screen.getByRole("button", { name: "I used the recovery room today" }));
    expect((await screen.findByRole("alert")).textContent).toBe("We couldn’t save that. Please try again.");
    fireEvent.click(screen.getByRole("button", { name: "I used the recovery room today" }));
    await screen.findByText("Your membership doesn’t include the Recovery Room.");
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("RecoveryLog on the QR page", () => {
  it("logs once on arrival (source qr), then says it's logged with the points", async () => {
    answers.push({ status: 200, body: { result: "logged", points: 25 } });
    render(<RecoveryLog initial="open" source="qr" look="page" />);
    await screen.findByRole("heading", { name: "Recovery room logged for today" });
    expect(screen.getByText("+25 points. Enjoy the recovery room.")).toBeTruthy();
    expect(sent()).toEqual([["/api/recovery/log", { source: "qr" }]]);
    expect(screen.getByRole("link", { name: "Go to Home" }).getAttribute("href")).toBe("/");
  });
  it("already logged (by now or earlier): 'Already logged today', and no second log is sent", async () => {
    render(<RecoveryLog initial="logged" source="qr" look="page" />);
    expect(screen.getByRole("heading", { name: "Already logged today" })).toBeTruthy();
    await act(async () => {});
    expect(fetchMock).not.toHaveBeenCalled();
    cleanup();
    answers.push({ status: 200, body: { result: "already" } });
    render(<RecoveryLog initial="open" source="qr" look="page" />);
    await screen.findByRole("heading", { name: "Already logged today" });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });
  it("signed out meanwhile: offers sign in that comes back here", async () => {
    answers.push({ status: 401, body: { error: "signed_out" } });
    render(<RecoveryLog initial="open" source="qr" look="page" />);
    expect((await screen.findByRole("link", { name: "Sign in" })).getAttribute("href")).toBe("/join?then=recovery");
  });
});
