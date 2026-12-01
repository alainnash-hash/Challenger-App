import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { parseServerEnv } from "./env.server";

// Synthetic configuration; never use project keys in tests.
const serverFixture = {
  NEXT_PUBLIC_SUPABASE_URL: "https://supabase.example.test",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-publishable-key",
  SUPABASE_SECRET_KEY: "fixture-secret-not-real",
};

describe("server environment", () => {
  it("accepts the required configuration without later-session variables", () => {
    expect(parseServerEnv(serverFixture)).toMatchObject(serverFixture);
  });

  it.each([undefined, "", "   "])(
    "requires a nonblank server key (%j)",
    (key) => {
      expect(() =>
        parseServerEnv({ ...serverFixture, SUPABASE_SECRET_KEY: key }),
      ).toThrow("Invalid or missing environment variables: SUPABASE_SECRET_KEY");
    },
  );

  it("accepts empty future variables from the environment template", () => {
    const result = parseServerEnv({
      ...serverFixture,
      AHP_SYNC_BASE_URL: "",
      AHP_SYNC_API_KEY: "",
      AHP_SYNC_WEBHOOK_SECRET: "",
      REWARDS_ADMIN_KEY: "",
      CRON_SECRET: "",
    });

    expect(result.AHP_SYNC_BASE_URL).toBeUndefined();
    expect(result.AHP_SYNC_API_KEY).toBeUndefined();
    expect(result.AHP_SYNC_WEBHOOK_SECRET).toBeUndefined();
    expect(result.REWARDS_ADMIN_KEY).toBeUndefined();
    expect(result.CRON_SECRET).toBeUndefined();
  });

  it("rejects an invalid future API URL without exposing its value or keys", () => {
    expect(() =>
      parseServerEnv({
        ...serverFixture,
        AHP_SYNC_BASE_URL: "invalid-url-with-fixture-sensitive-value",
      }),
    ).toThrow(/^Invalid or missing environment variables: AHP_SYNC_BASE_URL$/);
  });
});
