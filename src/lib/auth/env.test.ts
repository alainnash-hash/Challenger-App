import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { getAuthEnv } from "./env";

describe("email delivery configuration", () => {
  it.each([{}, { AUTH_EMAIL_ENABLED: "" }, { AUTH_EMAIL_ENABLED: "false" }])("disables email by default", (source) => {
    expect(getAuthEnv(source).emailEnabled).toBe(false);
  });
  it("requires an explicit site origin when enabling email", () => {
    expect(() => getAuthEnv({ AUTH_EMAIL_ENABLED: "true" })).toThrow("AUTH_SITE_URL");
  });
  it("accepts a configured origin without requiring the admin key", () => {
    expect(getAuthEnv({ AUTH_EMAIL_ENABLED: "true", AUTH_SITE_URL: "https://app.example.test/" })).toEqual({ emailEnabled: true, siteUrl: "https://app.example.test" });
  });
  it.each(["yes", "TRUE", "1"])("rejects ambiguous enablement %s", (flag) => {
    expect(() => getAuthEnv({ AUTH_EMAIL_ENABLED: flag })).toThrow("AUTH_EMAIL_ENABLED");
  });
  it("reports the variable name without leaking a bad value", () => {
    expect(() => getAuthEnv({ AUTH_EMAIL_ENABLED: "true", AUTH_SITE_URL: "fixture-private-invalid-url" })).toThrow(/^Invalid or missing environment variables: AUTH_SITE_URL$/);
  });
});
