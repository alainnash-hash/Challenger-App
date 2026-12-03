import type { CookieMethodsServer } from "@supabase/ssr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  browser: vi.fn(),
  server: vi.fn(),
  admin: vi.fn(),
  cookies: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@supabase/ssr", () => ({
  createBrowserClient: mocks.browser,
  createServerClient: mocks.server,
}));
vi.mock("@supabase/supabase-js", () => ({ createClient: mocks.admin }));
vi.mock("next/headers", () => ({
  cookies: mocks.cookies,
  headers: async () => new Headers({ "x-forwarded-proto": "https" }),
}));

import { createAdminClient } from "./admin";
import { createClient as createBrowserClient } from "./client";
import { createClient as createServerClient } from "./server";

// Synthetic configuration and cookies; Supabase and Next's request API are mocked.
const fixtureUrl = "https://supabase.example.test";
const fixturePublicKey = "fixture-publishable-key";
const fixtureSecretKey = "fixture-secret-not-real";

function cookieAdapter(index = 0) {
  const options = mocks.server.mock.calls[index]?.[2] as
    | { cookies: CookieMethodsServer }
    | undefined;
  if (!options?.cookies.setAll) {
    throw new Error("Expected a server client with a cookie adapter");
  }
  return { getAll: options.cookies.getAll, setAll: options.cookies.setAll };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", fixtureUrl);
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", fixturePublicKey);
  vi.stubEnv("SUPABASE_SECRET_KEY", fixtureSecretKey);
});

afterEach(() => vi.unstubAllEnvs());

describe("Supabase client boundaries", () => {
  it("creates the browser client with only public credentials", () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", undefined);
    const client = {};
    mocks.browser.mockReturnValue(client);

    expect(createBrowserClient()).toBe(client);
    expect(mocks.browser).toHaveBeenCalledWith(fixtureUrl, fixturePublicKey);
    expect(mocks.admin).not.toHaveBeenCalled();
  });

  it("rejects missing browser configuration before constructing a client", () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined);

    expect(() => createBrowserClient()).toThrow("NEXT_PUBLIC_SUPABASE_URL");
    expect(mocks.browser).not.toHaveBeenCalled();
  });

  it("disables session storage, refresh and URL detection on the service client", () => {
    const client = {};
    mocks.admin.mockReturnValue(client);

    expect(createAdminClient()).toBe(client);
    expect(mocks.admin).toHaveBeenCalledWith(fixtureUrl, fixtureSecretKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    expect(mocks.cookies).not.toHaveBeenCalled();
  });

  it("rejects a missing service key before constructing an admin client", () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", undefined);

    expect(() => createAdminClient()).toThrow("SUPABASE_SECRET_KEY");
    expect(mocks.admin).not.toHaveBeenCalled();
  });

  it("awaits the request cookie store and forwards cookie changes and options", async () => {
    const saved = [{ name: "fixture-session", value: "fixture-value" }];
    const set = vi.fn();
    mocks.cookies.mockResolvedValue({ getAll: () => saved, set });
    const client = {};
    mocks.server.mockReturnValue(client);

    expect(await createServerClient()).toBe(client);
    expect(mocks.server).toHaveBeenCalledWith(
      fixtureUrl,
      fixturePublicKey,
      expect.any(Object),
    );
    expect(mocks.server.mock.calls[0]?.[2].cookieOptions).toEqual({ httpOnly: true, secure: true, sameSite: "lax", path: "/" });
    const adapter = cookieAdapter();
    expect(await adapter.getAll()).toEqual(saved);

    const options = { httpOnly: true, path: "/", secure: true };
    await adapter.setAll(
      [{ name: "fixture-session", value: "fixture-refreshed", options }],
      {},
    );
    expect(set).toHaveBeenCalledWith(
      "fixture-session",
      "fixture-refreshed",
      options,
    );
  });

  it("supports a read-only cookie store in Server Components", async () => {
    mocks.cookies.mockResolvedValue({
      getAll: () => [],
      set: () => {
        throw new Error("Fixture read-only cookie store");
      },
    });
    await createServerClient();

    expect(() =>
      cookieAdapter().setAll(
        [{ name: "fixture-session", value: "fixture-value", options: {} }],
        {},
      ),
    ).not.toThrow();
  });

  it("keeps cookie stores separate across server requests", async () => {
    const first = [{ name: "fixture-session", value: "fixture-first" }];
    const second = [{ name: "fixture-session", value: "fixture-second" }];
    mocks.cookies
      .mockResolvedValueOnce({ getAll: () => first, set: vi.fn() })
      .mockResolvedValueOnce({ getAll: () => second, set: vi.fn() });

    await createServerClient();
    await createServerClient();

    expect(mocks.cookies).toHaveBeenCalledTimes(2);
    expect(mocks.server).toHaveBeenCalledTimes(2);
    expect(await cookieAdapter(0).getAll()).toEqual(first);
    expect(await cookieAdapter(1).getAll()).toEqual(second);
  });

  it("propagates a request-context failure without constructing a client", async () => {
    mocks.cookies.mockRejectedValue(new Error("Fixture request-context failure"));

    await expect(createServerClient()).rejects.toThrow(
      "Fixture request-context failure",
    );
    expect(mocks.server).not.toHaveBeenCalled();
  });
});
