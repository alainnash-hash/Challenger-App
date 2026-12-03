import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: vi.fn() }));
import { hasVerifiedEmail, recordVerifiedEmail } from "./verified-email";

describe("code-proven email", () => {
  it("matches only the email a code proved", () => {
    expect(hasVerifiedEmail({ email: "Sam@Example.test", app_metadata: { verified_email: "sam@example.test" } })).toBe(true);
    // Changed after sign-in: no longer the proven address.
    expect(hasVerifiedEmail({ email: "victim@example.test", app_metadata: { verified_email: "sam@example.test" } })).toBe(false);
    expect(hasVerifiedEmail({ email: "sam@example.test", app_metadata: {} })).toBe(false);
    expect(hasVerifiedEmail({ email: undefined, app_metadata: { verified_email: "sam@example.test" } })).toBe(false);
  });
  it("records the email without dropping existing app metadata", async () => {
    const updateUserById = vi.fn().mockResolvedValue({ error: null });
    const admin = { auth: { admin: {
      getUserById: vi.fn().mockResolvedValue({ data: { user: { app_metadata: { provider: "email", providers: ["email"] } } }, error: null }),
      updateUserById,
    } } };
    await recordVerifiedEmail("user-1", " Sam@Example.test ", admin as never);
    expect(updateUserById).toHaveBeenCalledWith("user-1", { app_metadata: { provider: "email", providers: ["email"], verified_email: "sam@example.test" } });
  });
});
