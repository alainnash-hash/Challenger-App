import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { AhpSyncUnavailable, createAhpSyncClient } from "./client";

// A stand-in for ahp-sync: no network, synthetic member numbers only.
const env = { AHP_SYNC_BASE_URL: "https://sync.example.test/", AHP_SYNC_API_KEY: "fixture-key-not-real-0123456789abcdef" };
const reply = (status: number, body: unknown) => vi.fn<typeof fetch>().mockResolvedValue(Response.json(body, { status }));

describe("ahp-sync client", () => {
  it("is off until both the address and key are set", () => {
    expect(createAhpSyncClient({})).toBeNull();
    expect(createAhpSyncClient({ AHP_SYNC_BASE_URL: env.AHP_SYNC_BASE_URL })).toBeNull();
  });
  it("sends the key server-side and checks the lookup answer", async () => {
    const fetchImpl = reply(200, { state: "one", member: { memberNumber: "ASSE0001", firstName: "Sam", status: "Active", memberClass: "customer", extra: "dropped" } });
    const client = createAhpSyncClient(env, fetchImpl)!;
    expect(await client.lookup("sam@example.test")).toEqual({ state: "one", member: { memberNumber: "ASSE0001", firstName: "Sam", status: "Active", memberClass: "customer" } });
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("https://sync.example.test/api/rewards/member-lookup");
    expect((init?.headers as Record<string, string>)["x-ahp-sync-key"]).toBe(env.AHP_SYNC_API_KEY);
    expect(init?.body).toBe(JSON.stringify({ email: "sam@example.test" }));
  });
  it("treats an unexpected answer or a failure as unavailable", async () => {
    await expect(createAhpSyncClient(env, reply(200, { state: "maybe" }))!.lookup("a@example.test")).rejects.toBeInstanceOf(AhpSyncUnavailable);
    await expect(createAhpSyncClient(env, reply(503, { error: "down" }))!.lookup("a@example.test")).rejects.toBeInstanceOf(AhpSyncUnavailable);
    const offline = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("fetch failed"));
    await expect(createAhpSyncClient(env, offline)!.lookup("a@example.test")).rejects.toBeInstanceOf(AhpSyncUnavailable);
  });
  it("reports why a link was refused (agreed 404 and 409 answers)", async () => {
    expect(await createAhpSyncClient(env, reply(200, { ok: true }))!.link("ASSE0001", true)).toBe("ok");
    expect(await createAhpSyncClient(env, reply(404, { error: "not_found" }))!.link("ASSE0001", true)).toBe("not_found");
    expect(await createAhpSyncClient(env, reply(409, { error: "not_current" }))!.link("ASSE0001", true)).toBe("not_current");
    await expect(createAhpSyncClient(env, reply(500, {}))!.link("ASSE0001", true)).rejects.toBeInstanceOf(AhpSyncUnavailable);
    // Only the agreed codes count; anything else is an outage, never a final answer (M5).
    await expect(createAhpSyncClient(env, reply(404, {}))!.link("1126", true)).rejects.toBeInstanceOf(AhpSyncUnavailable);
    await expect(createAhpSyncClient(env, reply(409, { error: "other" }))!.link("1126", true)).rejects.toBeInstanceOf(AhpSyncUnavailable);
    expect(await createAhpSyncClient(env, reply(409, { error: "email_mismatch" }))!.link("1126", true)).toBe("email_mismatch");
    const fetchImpl = reply(200, { ok: true });
    await createAhpSyncClient(env, fetchImpl)!.link("1126", true, { kind: "self", email: "sam@example.test", rewardsAccountId: "m-1" });
    expect(JSON.parse(String(fetchImpl.mock.calls[0]![1]?.body))).toEqual({ memberNumber: "1126", linked: true, email: "sam@example.test", linkedBy: { kind: "self" }, rewardsAccountId: "m-1" });
  });
  it("reads membership and attendance in the agreed shapes", async () => {
    const membership = { memberNumber: "ASSE0001", status: "Active", current: true, memberClass: "customer", planKind: "membership",
      plan: "Gold (Direct Debit)", recoveryAccess: true, classAccess: false, includedSessionsPerWeek: 1, asOf: "2026-12-03T08:00:00Z" };
    expect(await createAhpSyncClient(env, reply(200, membership))!.membership("ASSE0001")).toEqual(membership);
    expect(await createAhpSyncClient(env, reply(404, { error: "not_found" }))!.membership("ASSE0001")).toBeNull();
    const fetchImpl = reply(200, { days: [{ date: "2026-12-01", kinds: ["gym", "recovery"] }] });
    expect(await createAhpSyncClient(env, fetchImpl)!.attendance("ASSE0001", "2024-05-27")).toEqual([{ date: "2026-12-01", kinds: ["gym", "recovery"] }]);
    expect(fetchImpl.mock.calls[0]![0]).toBe("https://sync.example.test/api/rewards/attendance?member=ASSE0001&from=2024-05-27");
  });
});
