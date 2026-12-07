// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  env: { BENCHMARKS: undefined as string | undefined, BENCHMARKS_TEST_MEMBERS: undefined as string | undefined },
  claims: vi.fn(),
  maybeSingle: vi.fn(),
  createClient: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: () => mocks.env }));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
import { benchmarksEnabled, benchmarksGate } from "./benchmarks-flag.server";

beforeEach(() => {
  vi.resetAllMocks();
  mocks.env.BENCHMARKS = undefined;
  mocks.env.BENCHMARKS_TEST_MEMBERS = undefined;
  mocks.claims.mockResolvedValue({ data: { claims: { sub: "user-1" } }, error: null });
  mocks.maybeSingle.mockResolvedValue({ data: { clubfit_member_id: "ASSE3129" }, error: null });
  const query = { select: () => query, eq: () => query, maybeSingle: mocks.maybeSingle };
  mocks.createClient.mockResolvedValue({ auth: { getClaims: mocks.claims }, from: () => query });
});

describe("is Benchmarks on for this member", () => {
  it("is off by default and never even looks the member up", async () => {
    expect(await benchmarksEnabled()).toBe(false);
    mocks.env.BENCHMARKS = "off";
    expect(await benchmarksEnabled()).toBe(false);
    mocks.env.BENCHMARKS = "nonsense";
    expect(await benchmarksEnabled()).toBe(false);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("is on for everyone when on, with no lookup", async () => {
    mocks.env.BENCHMARKS = "on";
    expect(await benchmarksEnabled()).toBe(true);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("in test mode is on only for a member number on the list", async () => {
    mocks.env.BENCHMARKS = "test";
    mocks.env.BENCHMARKS_TEST_MEMBERS = "ASSE3129, 1043";
    expect(await benchmarksEnabled()).toBe(true);
    mocks.maybeSingle.mockResolvedValue({ data: { clubfit_member_id: "1043" }, error: null });
    expect(await benchmarksEnabled()).toBe(true);
    mocks.maybeSingle.mockResolvedValue({ data: { clubfit_member_id: "ASSE0001" }, error: null });
    expect(await benchmarksEnabled()).toBe(false);
  });

  it("in test mode with an empty list, nobody; and with no session or no member row, nobody", async () => {
    mocks.env.BENCHMARKS = "test";
    expect(await benchmarksEnabled()).toBe(false);
    mocks.env.BENCHMARKS_TEST_MEMBERS = "ASSE3129";
    mocks.claims.mockResolvedValue({ data: null, error: { message: "no session" } });
    expect(await benchmarksEnabled()).toBe(false);
    mocks.claims.mockResolvedValue({ data: { claims: { sub: "user-1" } }, error: null });
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    expect(await benchmarksEnabled()).toBe(false);
  });

  it("hides it when something goes wrong", async () => {
    mocks.env.BENCHMARKS = "test";
    mocks.env.BENCHMARKS_TEST_MEMBERS = "ASSE3129";
    mocks.createClient.mockRejectedValue(new Error("down"));
    expect(await benchmarksEnabled()).toBe(false);
  });
});

describe("the route gate", () => {
  it("answers 404, not cached, while Benchmarks is dark for the caller", async () => {
    const response = await benchmarksGate();
    expect(response?.status).toBe(404);
    expect(await response?.json()).toEqual({ error: "not_found" });
    expect(response?.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it("lets the request through when it is on, or for a listed tester", async () => {
    mocks.env.BENCHMARKS = "on";
    expect(await benchmarksGate()).toBeNull();
    mocks.env.BENCHMARKS = "test";
    mocks.env.BENCHMARKS_TEST_MEMBERS = "ASSE3129";
    expect(await benchmarksGate()).toBeNull();
    mocks.maybeSingle.mockResolvedValue({ data: { clubfit_member_id: "ASSE0001" }, error: null });
    expect((await benchmarksGate())?.status).toBe(404);
  });
});
