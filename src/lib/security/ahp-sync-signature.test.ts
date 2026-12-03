import { describe, expect, it } from "vitest";
import { verifyAhpSyncSignature } from "./ahp-sync-signature";

// The shared test vector from the contract; ahp-sync tests the same one.
const secret = "test-secret-not-real-0123456789";
const time = "1796290000";
const body = '{"events":[{"event_id":"att:ASSE0001:2026-12-03:3f2a","seq":1,"type":"attendance.day","member":"ASSE0001","date":"2026-12-03","kinds":["gym"]}]}';
const signature = "e56abdec2789de16384ffec99b08ff54770b2981700d09383e070c0582b73408";
const now = Number(time) * 1000;

describe("ahp-sync check-in signatures", () => {
  it("accept the contract's test vector", () => {
    expect(verifyAhpSyncSignature({ secret, time, signature, body, now })).toBe(true);
  });
  it("refuse a changed body, another secret, or a malformed signature", () => {
    expect(verifyAhpSyncSignature({ secret, time, signature, body: body.replace('"gym"', '"recovery"'), now })).toBe(false);
    expect(verifyAhpSyncSignature({ secret: `${secret}x`, time, signature, body, now })).toBe(false);
    expect(verifyAhpSyncSignature({ secret, time, signature: signature.toUpperCase(), body, now })).toBe(false);
    expect(verifyAhpSyncSignature({ secret, time, signature: signature.slice(2), body, now })).toBe(false);
    expect(verifyAhpSyncSignature({ secret, time, signature: null, body, now })).toBe(false);
  });
  it("refuse signatures more than five minutes old or ahead", () => {
    expect(verifyAhpSyncSignature({ secret, time, signature, body, now: now + 300_000 })).toBe(true);
    expect(verifyAhpSyncSignature({ secret, time, signature, body, now: now + 301_000 })).toBe(false);
    expect(verifyAhpSyncSignature({ secret, time, signature, body, now: now - 301_000 })).toBe(false);
    expect(verifyAhpSyncSignature({ secret, time: "17962900.5", signature, body, now })).toBe(false);
  });
  it("refuse a secret too short to be the real one", () => {
    expect(verifyAhpSyncSignature({ secret: "short", time, signature, body, now })).toBe(false);
  });
});
