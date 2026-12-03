// @vitest-environment node
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyStandardWebhook } from "./webhook-signature";

const key = Buffer.from("fixture-hook-key-not-a-real-secret");
const secret = `v1,whsec_${key.toString("base64")}`;
const now = 1_800_000_000_000;
const timestamp = String(now / 1000);
const body = '{"user":{"email":"member@example.test"}}';
const sign = (content: string, signingKey = key) => `v1,${createHmac("sha256", signingKey).update(content).digest("base64")}`;
const signature = sign(`msg_1.${timestamp}.${body}`);
const base = { secret, id: "msg_1", timestamp, signature, body, now };

describe("Standard Webhooks signature", () => {
  it("accepts a correctly signed request", () => {
    expect(verifyStandardWebhook(base)).toBe(true);
  });
  it("accepts when any one of several listed signatures matches", () => {
    expect(verifyStandardWebhook({ ...base, signature: `v1,${Buffer.alloc(32).toString("base64")} ${signature}` })).toBe(true);
  });
  it.each([
    ["a changed body", { body: body.replace("member", "other") }],
    ["a different message id", { id: "msg_2" }],
    ["a different secret", { secret: `v1,whsec_${Buffer.from("another-key").toString("base64")}` }],
    ["a malformed secret", { secret: "whsec_abc" }],
    ["an empty secret key", { secret: "v1,whsec_" }],
    ["a stale timestamp", { now: now + 301_000 }],
    ["a future timestamp", { now: now - 301_000 }],
    ["a non-numeric timestamp", { timestamp: "soon" }],
    ["missing headers", { id: null, timestamp: null, signature: null }],
    ["an unversioned signature", { signature: signature.slice(3) }],
    ["a truncated signature", { signature: signature.slice(0, 20) }],
  ])("rejects %s", (_label, change) => {
    expect(verifyStandardWebhook({ ...base, ...change })).toBe(false);
  });
});
