// @vitest-environment node
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";

const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const origin = "https://app.example.test";

function worker() {
  const listeners = new Map<string, (event: unknown) => void>();
  const cache = { put: vi.fn(), match: vi.fn() };
  const caches = { open: vi.fn().mockResolvedValue(cache), keys: vi.fn(), delete: vi.fn() };
  const fetch = vi.fn<(request: Request) => Promise<Response>>();
  const claim = vi.fn();
  runInNewContext(source, {
    self: { location: { origin, href: `${origin}/sw.js?v=abc123` }, clients: { claim }, addEventListener: (name: string, fn: (event: unknown) => void) => listeners.set(name, fn) },
    caches, fetch, Request, Response, URL,
  });

  function listener(name: string) {
    const callback = listeners.get(name);
    if (!callback) throw new Error("Missing worker listener");
    return callback;
  }

  function lifecycle(name: string) {
    const waitUntil = vi.fn<(work: Promise<unknown>) => void>();
    listener(name)({ waitUntil });
    const work = waitUntil.mock.calls[0]?.[0];
    if (!work) throw new Error("Missing worker lifecycle promise");
    return work;
  }

  function request(path: string, mode = "navigate", method = "GET") {
    const respondWith = vi.fn<(work: Promise<Response>) => void>();
    listener("fetch")({ request: { url: new URL(path, origin).href, mode, method }, respondWith });
    return respondWith;
  }

  return { cache, caches, fetch, claim, lifecycle, request };
}

describe("offline shell privacy", () => {
  it("precaches without credentials and discovers only same-origin static dependencies", async () => {
    const runtime = worker();
    runtime.fetch.mockImplementation(async (request) => {
      if (["/", "/offline"].includes(new URL(request.url).pathname)) {
        return new Response('<link href="/_next/static/chunks/app.css"><script src="/_next/static/app.js"></script><script src="https://supabase.example.test/private.js"></script>', {
          headers: { "content-type": "text/html" },
        });
      }
      if (new URL(request.url).pathname.endsWith(".css")) {
        return new Response('@font-face { src: url("../media/font.woff2"); }', {
          headers: { "content-type": "text/css" },
        });
      }
      return new Response("fixture static asset");
    });

    await runtime.lifecycle("install");
    const urls = runtime.fetch.mock.calls.map(([request]) => request.url);
    expect(urls).toContain(`${origin}/offline`);
    expect(urls).not.toContain(`${origin}/`);
    expect(urls).not.toContain(`${origin}/join`);
    expect(urls).not.toContain(`${origin}/account`);
    expect(urls).toContain(`${origin}/_next/static/chunks/app.css`);
    expect(urls).toContain(`${origin}/_next/static/app.js`);
    expect(urls).toContain(`${origin}/_next/static/media/font.woff2`);
    expect(urls.every((url) => url.startsWith(origin))).toBe(true);
    expect(runtime.fetch.mock.calls.every(([request]) => request.credentials === "omit")).toBe(true);
  });

  it("fails installation when the offline shell cannot be fetched", async () => {
    const runtime = worker();
    runtime.fetch.mockResolvedValue(new Response("fixture failure", { status: 503 }));

    await expect(runtime.lifecycle("install")).rejects.toThrow("Offline shell could not be cached");
  });

  it.each([
    ["/api/health", "navigate", "GET"],
    ["/api/admin/example", "cors", "POST"],
    ["https://supabase.example.test/rest/v1/members", "cors", "GET"],
    ["/missions", "navigate", "POST"],
    ["/join", "navigate", "GET"],
    ["/account", "navigate", "GET"],
    ["/auth/callback?code=fixture-private-code", "navigate", "GET"],
    ["/auth/sign-out", "navigate", "POST"],
  ])("does not intercept %s (%s, %s)", (path, mode, method) => {
    const runtime = worker();
    expect(runtime.request(path, mode, method)).not.toHaveBeenCalled();
    expect(runtime.cache.put).not.toHaveBeenCalled();
  });

  it("never caches successful runtime page navigations", async () => {
    const runtime = worker();
    runtime.fetch.mockResolvedValue(new Response("fixture private page"));
    const response = await runtime.request("/missions").mock.calls[0]?.[0];

    expect(await response?.text()).toBe("fixture private page");
    expect(runtime.caches.open).not.toHaveBeenCalled();
    expect(runtime.cache.put).not.toHaveBeenCalled();
  });

  it("falls back only to the offline shell when navigation fails", async () => {
    const runtime = worker();
    runtime.fetch.mockRejectedValue(new Error("fixture offline"));
    runtime.cache.match.mockResolvedValue(new Response("fixture offline shell"));
    const response = await runtime.request("/missions").mock.calls[0]?.[0];

    expect(await response?.text()).toBe("fixture offline shell");
    expect(runtime.cache.match).toHaveBeenCalledWith("/offline");
  });

  it("returns a network error if no offline shell is available", async () => {
    const runtime = worker();
    runtime.fetch.mockRejectedValue(new Error("fixture offline"));
    const response = await runtime.request("/missions").mock.calls[0]?.[0];

    expect(response?.type).toBe("error");
    expect(runtime.cache.put).not.toHaveBeenCalled();
  });

  it("serves cached gym branding without a network request", async () => {
    const runtime = worker();
    runtime.cache.match.mockResolvedValue(new Response("fixture logo"));
    const response = await runtime.request("/ahp-logo.png", "cors").mock.calls[0]?.[0];

    expect(await response?.text()).toBe("fixture logo");
    expect(runtime.fetch).not.toHaveBeenCalled();
  });

  it("caches a successfully fetched immutable static asset", async () => {
    const runtime = worker();
    runtime.fetch.mockResolvedValue(new Response("fixture script"));
    await runtime.request("/_next/static/app.js", "cors").mock.calls[0]?.[0];

    expect(runtime.cache.put).toHaveBeenCalledTimes(1);
  });

  it("does not cache a failed static asset response", async () => {
    const runtime = worker();
    runtime.fetch.mockResolvedValue(new Response("fixture missing", { status: 404 }));
    await runtime.request("/_next/static/missing.js", "cors").mock.calls[0]?.[0];

    expect(runtime.cache.put).not.toHaveBeenCalled();
  });

  it("removes only old caches belonging to this app", async () => {
    const runtime = worker();
    runtime.caches.keys.mockResolvedValue(["ahp-rewards-shell-v0", "ahp-rewards-shell-v1", "ahp-rewards-shell-abc123", "other-app-cache"]);

    await runtime.lifecycle("activate");
    expect(runtime.caches.delete.mock.calls).toEqual([["ahp-rewards-shell-v0"], ["ahp-rewards-shell-v1"]]);
    expect(runtime.claim).toHaveBeenCalledTimes(1);
  });

  it("names its cache after the build in the worker URL and drops older builds", async () => {
    const runtime = worker();
    runtime.fetch.mockResolvedValue(new Response("fixture", { headers: { "content-type": "image/png" } }));
    await runtime.lifecycle("install");
    expect(runtime.caches.open).toHaveBeenCalledWith("ahp-rewards-shell-abc123");

    runtime.caches.keys.mockResolvedValue(["ahp-rewards-shell-v2", "ahp-rewards-shell-abc123"]);
    await runtime.lifecycle("activate");
    expect(runtime.caches.delete.mock.calls).toEqual([["ahp-rewards-shell-v2"]]);
  });
});
