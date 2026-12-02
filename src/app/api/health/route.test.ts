import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  abortSignal: vi.fn(),
  single: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: mocks.createClient }));

import { GET } from "./route";

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  mocks.createClient.mockReturnValue({ from: mocks.from });
  mocks.from.mockReturnValue({ select: mocks.select });
  mocks.select.mockReturnValue({ eq: mocks.eq });
  mocks.eq.mockReturnValue({ abortSignal: mocks.abortSignal });
  mocks.abortSignal.mockReturnValue({ single: mocks.single });
});

afterEach(() => vi.restoreAllMocks());

describe("database health", () => {
  it.each(["Australia/Sydney", "Australia/Perth"])("returns the configured timezone %s", async (timezone) => {
    mocks.single.mockResolvedValue({ data: { timezone }, error: null });
    const response = await GET();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, db: true, timezone });
    expect(mocks.from).toHaveBeenCalledWith("settings");
    expect(mocks.select).toHaveBeenCalledWith("timezone");
    expect(mocks.eq).toHaveBeenCalledWith("id", true);
    expect(console.error).not.toHaveBeenCalled();
  });

  it("does not expose database error details", async () => {
    mocks.single.mockResolvedValue({ data: null, error: { message: "fixture-private-details" } });
    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, db: false });
    expect(console.error).toHaveBeenCalledWith("AHP health check failed", {
      stage: "query", status: null, code: "other",
    });
  });

  it.each([null, { timezone: "" }])("reports unavailable when settings are incomplete (%j)", async (data) => {
    mocks.single.mockResolvedValue({ data, error: null });
    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, db: false });
    expect(console.error).toHaveBeenCalledWith("AHP health check failed", {
      stage: "settings", status: null, code: "missing_timezone",
    });
  });

  it("handles request failure without exposing the exception", async () => {
    mocks.single.mockRejectedValue(new Error("fixture-sensitive-network-details"));
    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, db: false });
    expect(console.error).toHaveBeenCalledWith("AHP health check failed", {
      stage: "query", variables: [],
    });
  });

  it("handles missing server configuration without exposing it", async () => {
    mocks.createClient.mockImplementation(() => { throw new Error("fixture-private-config"); });
    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, db: false });
    expect(console.error).toHaveBeenCalledWith("AHP health check failed", {
      stage: "configuration", variables: [],
    });
  });

  it.each([[401, "42501"], [401, "PGRST301"], [406, "PGRST116"], [404, "PGRST205"]])(
    "logs only safe database status/code metadata (%s/%s)", async (status, code) => {
      mocks.single.mockResolvedValue({
        data: null, status, error: { code, message: "fixture-private-message", details: "fixture-private-details" },
      });
      const response = await GET();

      expect(await response.json()).toEqual({ ok: false, db: false });
      expect(console.error).toHaveBeenCalledWith("AHP health check failed", { stage: "query", status, code });
    },
  );

  it("does not log untrusted codes, statuses or configuration values", async () => {
    mocks.single.mockResolvedValue({
      data: null, status: "fixture-private-status", error: { code: "fixture-private-code" },
    });
    await GET();
    expect(console.error).toHaveBeenLastCalledWith("AHP health check failed", {
      stage: "query", status: null, code: "other",
    });

    mocks.createClient.mockImplementation(() => {
      throw new Error("Invalid or missing environment variables: SUPABASE_SECRET_KEY, fixture-private-value, AHP_SYNC_BASE_URL");
    });
    await GET();
    expect(console.error).toHaveBeenLastCalledWith("AHP health check failed", {
      stage: "configuration", variables: ["SUPABASE_SECRET_KEY", "AHP_SYNC_BASE_URL"],
    });
  });
});
