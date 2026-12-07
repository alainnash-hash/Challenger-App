import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), limit: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/env", () => ({ getAuthEnv: () => ({ siteUrl: "https://rewards.example.test", emailEnabled: true }) }));
vi.mock("@/lib/security/rate-limit", () => ({ takeRateLimit: mocks.limit }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc }) }));
import { setSingletSize } from "./singlet-action";

function post(fields: Record<string, string>, { origin = "https://rewards.example.test", json = false } = {}) {
  return new Request("https://rewards.example.test/api/survivor/singlet", { method: "POST", body: new URLSearchParams(fields).toString(),
    headers: { origin, "content-type": "application/x-www-form-urlencoded", ...(json ? { accept: "application/json" } : {}) } });
}
const answer = async (response: Response) => (await response.json()) as { outcome: string };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1" } }, error: null });
  mocks.limit.mockResolvedValue("ok");
  mocks.rpc.mockResolvedValue({ data: { result: "saved" }, error: null });
});

describe("singlet size route", () => {
  it("saves a size through set_singlet_size and says so", async () => {
    const response = await setSingletSize(post({ size: "womens-m" }, { json: true }));
    expect(mocks.rpc).toHaveBeenCalledWith("set_singlet_size", { p_size: "womens-m" });
    expect(await answer(response)).toEqual({ outcome: "saved" });
  });
  it("hands a plain form back to Home with the outcome", async () => {
    const response = await setSingletSize(post({ size: "mens-xl" }));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/?survivor=saved");
  });
  it("no longer passes the retired answers on: size_saved and not_reached read as 'unavailable'", async () => {
    for (const result of ["size_saved", "not_reached"]) {
      mocks.rpc.mockResolvedValue({ data: { result }, error: null });
      expect(await answer(await setSingletSize(post({ size: "mens-m" }, { json: true })))).toEqual({ outcome: "unavailable" });
    }
  });
  it.each(["locked", "not_joined", "not_running", "not_linked", "not_current", "invalid"])("passes %s on as the member's outcome", async (result) => {
    mocks.rpc.mockResolvedValue({ data: { result }, error: null });
    expect(await answer(await setSingletSize(post({ size: "mens-m" }, { json: true })))).toEqual({ outcome: result });
  });
  it("asks the database nothing for a size that isn't on the list", async () => {
    for (const size of ["mens-4xl", "kids-s", "", "mens-m'; drop table season_members;--"]) {
      expect(await answer(await setSingletSize(post({ size }, { json: true })))).toEqual({ outcome: "invalid" });
    }
    expect(await answer(await setSingletSize(post({}, { json: true })))).toEqual({ outcome: "invalid" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("refuses another site's form and a signed-out member", async () => {
    expect((await setSingletSize(post({ size: "mens-m" }, { origin: "https://evil.example" }))).status).toBe(403);
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect((await setSingletSize(post({ size: "mens-m" }, { json: true }))).status).toBe(401);
    expect((await setSingletSize(post({ size: "mens-m" }))).headers.get("location")).toBe("/join");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("is rate limited, and says so", async () => {
    mocks.limit.mockResolvedValue("limited");
    expect(await answer(await setSingletSize(post({ size: "mens-m" }, { json: true })))).toEqual({ outcome: "limited" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("never reports a save it didn't get: errors and odd answers are 'didn't go through'", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    expect(await answer(await setSingletSize(post({ size: "mens-m" }, { json: true })))).toEqual({ outcome: "unavailable" });
    mocks.rpc.mockResolvedValue({ data: { result: "something_new" }, error: null });
    expect(await answer(await setSingletSize(post({ size: "mens-m" }, { json: true })))).toEqual({ outcome: "unavailable" });
    mocks.rpc.mockRejectedValue(new Error("down"));
    expect(await answer(await setSingletSize(post({ size: "mens-m" }, { json: true })))).toEqual({ outcome: "unavailable" });
  });
});
