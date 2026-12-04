import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
import { maskEmail } from "./store";

describe("masking an email for reception", () => {
  it("keeps the first letter and the domain only", () => {
    expect(maskEmail("sam@example.test")).toBe("s***@example.test");
    expect(maskEmail("a@b.test")).toBe("a***@b.test");
  });
  it("shows nothing of something that isn't an address", () => {
    expect(maskEmail("no-at-sign")).toBe("***");
    expect(maskEmail("@example.test")).toBe("***");
  });
});
