import { describe, expect, it } from "vitest";
import { buildCsp } from "./csp";

const directives = (policy: string) => Object.fromEntries(policy.split("; ").map((part) => {
  const [name, ...values] = part.split(" ");
  return [name, values.join(" ")];
}));

describe("content security policy", () => {
  it("allows scripts only by nonce in production", () => {
    const policy = directives(buildCsp({ nonce: "fixture-nonce", dev: false, https: true }));
    expect(policy["script-src"]).toBe("'self' 'nonce-fixture-nonce' 'strict-dynamic'");
    expect(policy["style-src"]).toBe("'self' 'nonce-fixture-nonce'");
    expect(policy["script-src"]).not.toMatch(/unsafe-inline|unsafe-eval|https?:|\*/);
  });
  it("keeps member data on this origin and forbids framing, plugins and base hijacking", () => {
    const policy = directives(buildCsp({ nonce: "n", dev: false, https: true }));
    expect(policy["default-src"]).toBe("'self'");
    expect(policy["connect-src"]).toBe("'self'");
    expect(policy["form-action"]).toBe("'self'");
    expect(policy["frame-ancestors"]).toBe("'none'");
    expect(policy["object-src"]).toBe("'none'");
    expect(policy["base-uri"]).toBe("'none'");
    expect(policy).toHaveProperty("upgrade-insecure-requests");
  });
  it("relaxes only what local development needs and never upgrades plain-HTTP loopback", () => {
    const policy = directives(buildCsp({ nonce: "n", dev: true, https: false }));
    expect(policy["script-src"]).toContain("'unsafe-eval'");
    expect(policy["script-src"]).toContain("'nonce-n'");
    expect(policy).not.toHaveProperty("upgrade-insecure-requests");
  });
});
