import { beforeEach, describe, expect, it, vi } from "vitest";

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
  mocks.createClient.mockReturnValue({ from: mocks.from });
  mocks.from.mockReturnValue({ select: mocks.select });
  mocks.select.mockReturnValue({ eq: mocks.eq });
  mocks.eq.mockReturnValue({ abortSignal: mocks.abortSignal });
  mocks.abortSignal.mockReturnValue({ single: mocks.single });
});

describe("database health", () => {
  it.each(["Australia/Sydney", "Australia/Perth"])("returns the configured timezone %s", async (timezone) => {
    mocks.single.mockResolvedValue({ data: { timezone }, error: null });
    const response = await GET();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, db: true, timezone });
    expect(mocks.from).toHaveBeenCalledWith("settings");
    expect(mocks.select).toHaveBeenCalledWith("timezone");
    expect(mocks.eq).toHaveBeenCalledWith("id", true);
  });

  it("does not expose database error details", async () => {
    mocks.single.mockResolvedValue({ data: null, error: { message: "fixture-private-details" } });
    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, db: false });
  });

  it.each([null, { timezone: "" }])("reports unavailable when settings are incomplete (%j)", async (data) => {
    mocks.single.mockResolvedValue({ data, error: null });
    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, db: false });
  });

  it("handles request failure without exposing the exception", async () => {
    mocks.single.mockRejectedValue(new Error("fixture-sensitive-network-details"));
    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, db: false });
  });

  it("handles missing server configuration without exposing it", async () => {
    mocks.createClient.mockImplementation(() => { throw new Error("fixture-private-config"); });
    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ ok: false, db: false });
  });
});
