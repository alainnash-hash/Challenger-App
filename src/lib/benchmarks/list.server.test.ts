import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getClaims: vi.fn(), rpc: vi.fn(), createClient: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
import { loadBenchmarks } from "./list.server";

const id = "5c1e7a42-8b3d-4f60-9a21-3d4e5f6a7b8c";
const retest = { baselineSeconds: null, baselineSource: null, week6Open: false, done: false, points: 50 };
const exercise = { id, slug: null, name: "Sled push", unit: "kg", better: "higher", custom: true, takesReps: true, first: null, latest: null, best: null, entries: [] };

beforeEach(() => {
  vi.resetAllMocks();
  mocks.createClient.mockResolvedValue({ auth: { getClaims: mocks.getClaims }, rpc: mocks.rpc });
  mocks.getClaims.mockResolvedValue({ data: { claims: { sub: "user-1" } }, error: null });
});

describe("loadBenchmarks", () => {
  it("returns the member's list through their own session", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "ok", exercises: [exercise], retest }, error: null });
    expect(await loadBenchmarks()).toEqual({ kind: "linked", data: { exercises: [exercise], retest } });
    expect(mocks.rpc).toHaveBeenCalledWith("benchmark_list");
  });
  it("signed out: no database call", async () => {
    mocks.getClaims.mockResolvedValue({ data: { claims: null }, error: null });
    expect(await loadBenchmarks()).toEqual({ kind: "signed_out" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("an account that is not a linked member is 'unlinked'", async () => {
    mocks.rpc.mockResolvedValue({ data: { result: "not_linked" }, error: null });
    expect(await loadBenchmarks()).toEqual({ kind: "unlinked" });
  });
  it("is 'unavailable' for errors, odd answers, a different shape, or a throw (never throws itself)", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: new Error("x") });
    expect(await loadBenchmarks()).toEqual({ kind: "unavailable" });
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    expect(await loadBenchmarks()).toEqual({ kind: "unavailable" });
    mocks.rpc.mockResolvedValue({ data: { result: "limited" }, error: null });
    expect(await loadBenchmarks()).toEqual({ kind: "unavailable" });
    mocks.rpc.mockResolvedValue({ data: { result: "ok", exercises: [{ ...exercise, unit: "miles" }], retest }, error: null });
    expect(await loadBenchmarks()).toEqual({ kind: "unavailable" });
    mocks.rpc.mockResolvedValue({ data: { result: "ok", exercises: [exercise] }, error: null });
    expect(await loadBenchmarks()).toEqual({ kind: "unavailable" });
    mocks.rpc.mockResolvedValue({ data: { result: "ok", exercises: [exercise], retest: { ...retest, baselineSource: "guess" } }, error: null });
    expect(await loadBenchmarks()).toEqual({ kind: "unavailable" });
    mocks.rpc.mockRejectedValue(new Error("boom"));
    expect(await loadBenchmarks()).toEqual({ kind: "unavailable" });
    mocks.createClient.mockRejectedValue(new Error("boom"));
    expect(await loadBenchmarks()).toEqual({ kind: "unavailable" });
  });
});
