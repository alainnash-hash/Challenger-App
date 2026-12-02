import { afterEach, describe, expect, it, vi } from "vitest";
import { getPublicEnv, parseEnvironment, publicEnvSchema } from "./env";

// Synthetic configuration; no external requests are made.
const publicFixture = {
  NEXT_PUBLIC_SUPABASE_URL: "https://supabase.example.test",
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "fixture-publishable-key",
};

afterEach(() => vi.unstubAllEnvs());

describe("public environment", () => {
  it("reads the two public variables without requiring a server secret", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", publicFixture.NEXT_PUBLIC_SUPABASE_URL);
    vi.stubEnv(
      "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
      publicFixture.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    );
    vi.stubEnv("SUPABASE_SECRET_KEY", undefined);

    expect(getPublicEnv()).toEqual(publicFixture);
  });

  it("strips server secrets from public configuration", () => {
    const result = parseEnvironment(publicEnvSchema, {
      ...publicFixture,
      SUPABASE_SECRET_KEY: "fixture-secret-not-real",
    });

    expect(result).toEqual(publicFixture);
  });

  it("names every missing public variable", () => {
    expect(() => parseEnvironment(publicEnvSchema, {})).toThrow(
      "Invalid or missing environment variables: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
    );
  });

  it.each(["", "   "])("rejects a blank publishable key (%j)", (key) => {
    expect(() =>
      parseEnvironment(publicEnvSchema, {
        ...publicFixture,
        NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: key,
      }),
    ).toThrow("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
  });

  it.each(["invalid-url-fixture", "ftp://supabase.example.test"])(
    "rejects invalid or unsupported URLs without echoing the input (%s)",
    (url) => {
      expect(() =>
        parseEnvironment(publicEnvSchema, {
          ...publicFixture,
          NEXT_PUBLIC_SUPABASE_URL: url,
        }),
      ).toThrow(
        /^Invalid or missing environment variables: NEXT_PUBLIC_SUPABASE_URL$/,
      );
    },
  );
});
