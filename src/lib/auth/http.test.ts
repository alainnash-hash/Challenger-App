// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { privateAuthResponse, readAuthJson } from "./http";

describe("auth HTTP boundaries", () => {
  it("retains cookies while forbidding caching and referrer leakage", () => {
    const response = privateAuthResponse(new Response(null, { headers: { "Set-Cookie": "fixture=value; HttpOnly", "Cache-Control": "public, max-age=3600" } }));
    expect(response.headers.get("set-cookie")).toContain("fixture=value");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("same-origin");
    const callback = privateAuthResponse(new Response(null, { headers: { "Referrer-Policy": "no-referrer" } }));
    expect(callback.headers.get("referrer-policy")).toBe("no-referrer");
  });
  it("parses a bounded JSON body", async () => {
    const request = new Request("https://app.example.test", { method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" }, body: JSON.stringify({ email: "member@example.test" }) });
    expect(await readAuthJson(request)).toEqual({ email: "member@example.test" });
  });
  it.each(["text/plain", "application/x-www-form-urlencoded"])("rejects unexpected content type %s", async (type) => {
    await expect(readAuthJson(new Request("https://app.example.test", { method: "POST", headers: { "Content-Type": type }, body: "fixture" }))).rejects.toThrow("JSON body");
  });
  it("rejects chunked oversized bodies without trusting content-length", async () => {
    const cancel = vi.fn();
    const body = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode("x".repeat(4097))); }, cancel });
    const request = new Request("https://app.example.test", { method: "POST", headers: { "Content-Type": "application/json" }, body, duplex: "half" } as RequestInit);
    await expect(readAuthJson(request)).rejects.toThrow("too large");
    expect(cancel).toHaveBeenCalled();
  });
});
