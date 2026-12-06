import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashIp } from "../../../scripts/security-hash-ip.mjs";
import { countryOf, emailSubject, hashKeyFrom, securityHash, userSubject } from "./event-hash";

// Security Watch Part A, design tests 2 and 12: no raw address is stored, the
// hash uses its own key (never the Supabase secret key), and the helper prints
// exactly what the writers store.
const mocks = vi.hoisted(() => ({ env: vi.fn(), rpc: vi.fn(), signal: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.rpc }) }));
import { recordSecurityEvent, resetSecurityEventBrake, securityEventFailures } from "./events";

const hashKey = "fixture-security-hash-key-0123456789abcdef";
const supabaseSecret = "fixture-supabase-secret-key-0123456789abcd";
const address = "198.51.100.23";
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const request = (headers: Record<string, string>) => new Request("https://rewards.example.test/x", { headers });

beforeEach(() => {
  vi.resetAllMocks();
  resetSecurityEventBrake();
  mocks.env.mockReturnValue({ REWARDS_SECURITY_HASH_KEY: hashKey, SUPABASE_SECRET_KEY: supabaseSecret });
  mocks.signal.mockResolvedValue({ error: null });
  mocks.rpc.mockImplementation(() => ({ abortSignal: mocks.signal }));
});

describe("event hashing", () => {
  it("is a 12-character keyed HMAC, and nothing without a key of 32+ characters", () => {
    expect(securityHash(hashKey, address)).toBe(createHmac("sha256", hashKey).update(address).digest("hex").slice(0, 12));
    expect(securityHash(undefined, address)).toBeNull();
    expect(securityHash("too-short", address)).toBeNull();
  });
  it("keeps emails and user ids apart, and an email's case and spaces don't matter", () => {
    expect(emailSubject(hashKey, " ANON0001@Example.test ")).toBe(emailSubject(hashKey, "anon0001@example.test"));
    expect(emailSubject(hashKey, "x")?.slice(2)).not.toBe(userSubject(hashKey, "x")?.slice(2));
  });
  it("takes only a two-letter country from Vercel's header", () => {
    expect(countryOf(new Headers({ "x-vercel-ip-country": "au" }))).toBe("AU");
    expect(countryOf(new Headers({ "x-vercel-ip-country": "Australia" }))).toBeNull();
    expect(countryOf(new Headers())).toBeNull();
  });
});

describe("the hash key rule (review L1)", () => {
  it("refuses a hash key equal to the Supabase secret key, the admin key, the security key, the cron secret or the webhook secret", () => {
    expect(hashKeyFrom({ REWARDS_SECURITY_HASH_KEY: hashKey })).toBe(hashKey);
    for (const name of ["SUPABASE_SECRET_KEY", "REWARDS_ADMIN_KEY", "REWARDS_SECURITY_KEY", "CRON_SECRET", "AHP_SYNC_WEBHOOK_SECRET"]) {
      expect(hashKeyFrom({ REWARDS_SECURITY_HASH_KEY: hashKey, [name]: hashKey }), name).toBeUndefined();
    }
    expect(hashKeyFrom({ REWARDS_SECURITY_HASH_KEY: "short" })).toBeUndefined();
  });
  it("leaves every hash out when the hash key is the same as the admin key", async () => {
    mocks.env.mockReturnValue({ REWARDS_SECURITY_HASH_KEY: hashKey, REWARDS_ADMIN_KEY: hashKey });
    recordSecurityEvent(request({ "x-real-ip": address }), "code_wrong", { email: "anon0001@example.test" });
    await flush();
    expect(mocks.rpc.mock.calls[0]![1]).toMatchObject({ p_ip_hash: null, p_subject: null });
  });
});

describe("the per-instance brake (review H1)", () => {
  it("stops calling the database past 30 a minute from one address, but still records other addresses and member kinds", async () => {
    for (let i = 0; i < 35; i += 1) recordSecurityEvent(request({ "x-real-ip": address }), "admin_401");
    recordSecurityEvent(request({ "x-real-ip": "198.51.100.99" }), "admin_401");
    for (let i = 0; i < 35; i += 1) recordSecurityEvent(request({ "x-real-ip": address }), "claim_refused", { detail: "not_linked" });
    await flush();
    const kinds = mocks.rpc.mock.calls.map(([, args]) => args.p_kind);
    expect(kinds.filter((k) => k === "admin_401")).toHaveLength(31);
    expect(kinds.filter((k) => k === "claim_refused")).toHaveLength(35);
  });
  it("stops past 120 a minute of one kind from many addresses", async () => {
    for (let i = 0; i < 130; i += 1) recordSecurityEvent(request({ "x-real-ip": "198.51.100." + (i % 250) }), "webhook_bad_signature");
    await flush();
    expect(mocks.rpc).toHaveBeenCalledTimes(120);
  });
});

describe("recordSecurityEvent", () => {
  it("stores the address only as the keyed hash, plus the country", async () => {
    recordSecurityEvent(request({ "x-real-ip": address, "x-vercel-ip-country": "NZ" }), "admin_401", { detail: "admin" });
    await flush();
    expect(mocks.rpc).toHaveBeenCalledTimes(1);
    const [fn, args] = mocks.rpc.mock.calls[0]!;
    expect(fn).toBe("record_security_event");
    expect(args).toEqual({ p_kind: "admin_401", p_subject: null, p_user: null, p_ip_hash: securityHash(hashKey, address),
      p_country: "NZ", p_detail: "admin", p_counts: null });
    expect(JSON.stringify(args)).not.toContain(address);
  });
  it("never hashes with the Supabase secret key: without its own key, no hash at all", async () => {
    mocks.env.mockReturnValue({ SUPABASE_SECRET_KEY: supabaseSecret });
    recordSecurityEvent(request({ "x-real-ip": address }), "code_wrong", { email: "anon0001@example.test" });
    await flush();
    const args = mocks.rpc.mock.calls[0]![1];
    expect(args.p_ip_hash).toBeNull();
    expect(args.p_subject).toBeNull();
    expect(JSON.stringify(args)).not.toContain(securityHash(supabaseSecret, address)!);
  });
  it("drops a detail that isn't a small closed code", async () => {
    recordSecurityEvent(null, "claim_refused", { detail: "Some Free Text!" });
    await flush();
    expect(mocks.rpc.mock.calls[0]![1].p_detail).toBeNull();
  });
  it("gives the database a short timeout", async () => {
    recordSecurityEvent(null, "cron_401");
    await flush();
    expect(mocks.signal.mock.calls[0]![0]).toBeInstanceOf(AbortSignal);
  });
  it("never throws, and counts a failure (thrown, rejected or an error answer)", async () => {
    const before = securityEventFailures();
    mocks.rpc.mockImplementationOnce(() => { throw new Error("down"); });
    expect(() => recordSecurityEvent(null, "cron_401")).not.toThrow();
    mocks.signal.mockRejectedValueOnce(new Error("timeout"));
    recordSecurityEvent(null, "cron_401");
    mocks.signal.mockResolvedValueOnce({ error: { message: "x" } });
    recordSecurityEvent(null, "cron_401");
    mocks.env.mockImplementationOnce(() => { throw new Error("env"); });
    recordSecurityEvent(null, "cron_401");
    await flush();
    expect(securityEventFailures() - before).toBe(4);
  });
});

describe("npm run security:hash-ip", () => {
  it("prints exactly the hash the writers store for the same address and key", async () => {
    recordSecurityEvent(request({ "x-real-ip": address }), "admin_401");
    await flush();
    expect(hashIp(address, { REWARDS_SECURITY_HASH_KEY: hashKey })).toEqual({ out: mocks.rpc.mock.calls[0]![1].p_ip_hash, code: 0 });
  });
  it("prints the hash and nothing else from the command line, and refuses without a key or an address", () => {
    const script = path.resolve(process.cwd(), "scripts/security-hash-ip.mjs");
    const env = { ...process.env, REWARDS_SECURITY_HASH_KEY: hashKey };
    expect(execFileSync(process.execPath, [script, address], { env, encoding: "utf8" })).toBe(`${securityHash(hashKey, address)}\n`);
    expect(hashIp("", { REWARDS_SECURITY_HASH_KEY: hashKey }).code).toBe(1);
    expect(hashIp(address, {}).code).toBe(1);
    expect(hashIp(address, { REWARDS_SECURITY_HASH_KEY: hashKey, REWARDS_ADMIN_KEY: hashKey })).toEqual({ out: "REWARDS_SECURITY_HASH_KEY is not set in .env.local, is under 32 characters, or is the same as another secret.", code: 1 });
  });
});
