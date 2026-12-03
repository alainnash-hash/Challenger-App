import { describe, expect, it } from "vitest";
import { authSiteSchema, callbackCodeSchema, isSameOriginPost, signInCodeSchema, signInEmailSchema } from "./auth";

describe("email sign-in input", () => {
  it("normalizes a synthetic email without accepting extra fields", () => {
    expect(signInEmailSchema.parse({ email: "  MEMBER@EXAMPLE.TEST  " })).toEqual({ email: "member@example.test" });
    expect(signInEmailSchema.safeParse({ email: "member@example.test", next: "https://other.example.test" }).success).toBe(false);
  });
  it.each([null, "", "bad-address", "a\r\nb@example.test", "a".repeat(255) + "@example.test"])("rejects invalid email %j", (email) => {
    expect(signInEmailSchema.safeParse({ email }).success).toBe(false);
  });
  it.each([null, "", "a".repeat(2049)])("rejects missing or oversized callback code", (code) => {
    expect(callbackCodeSchema.safeParse(code).success).toBe(false);
  });
});

describe("auth origins", () => {
  it.each(["https://app.example.test", "http://localhost:3100", "http://127.0.0.1:3100"])("accepts configured origin %s", (url) => {
    expect(authSiteSchema.parse(url + "/")).toBe(url);
  });
  it.each(["http://app.example.test", "https://app.example.test/path", "https://app.example.test/?token=fixture", "https://app.example.test/#fragment", "https://user:fixture@app.example.test", "javascript:alert(1)"])("rejects unsafe site origin %s", (url) => {
    expect(authSiteSchema.safeParse(url).success).toBe(false);
  });
  it("accepts only an exact origin, including scheme and port", () => {
    expect(isSameOriginPost("https://app.example.test", "https://app.example.test/auth/sign-out")).toBe(true);
  });
  it.each([null, "null", "", "invalid", "http://app.example.test", "https://app.example.test:444", "https://other.example.test", "https://app.example.test/path", "https://app.example.test@other.example.test"])("rejects cross-site or invalid origin %j", (origin) => {
    expect(isSameOriginPost(origin, "https://app.example.test")).toBe(false);
  });
});

describe("sign-in codes", () => {
  it.each(["123456", "1234567", "12345678"])("accepts %s (the hosted project sends 8 digits)", (code) => {
    expect(signInCodeSchema.safeParse({ email: "member@example.test", code }).success).toBe(true);
  });
  it.each(["12345", "123456789", "12345a78", ""])("rejects %s", (code) => {
    expect(signInCodeSchema.safeParse({ email: "member@example.test", code }).success).toBe(false);
  });
});
