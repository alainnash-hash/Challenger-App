import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ createClient: vi.fn(), getUser: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mocks.createClient }));
import { getAccountSession, getVerifiedSession } from "./session";

beforeEach(() => { vi.resetAllMocks(); mocks.createClient.mockResolvedValue({ auth: { getUser: mocks.getUser } }); });

describe("verified account access", () => {
  it("grants access only after server-side user verification", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "00000000-0000-4000-8000-000000000001" } }, error: null });
    expect(await getVerifiedSession()).toBe("signed_in");
    expect(mocks.getUser).toHaveBeenCalledOnce();
  });
  it("gives the verified member's own email for their account page", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "00000000-0000-4000-8000-000000000001", email: "member@example.test" } }, error: null });
    expect(await getAccountSession()).toEqual({ status: "signed_in", email: "member@example.test" });
    mocks.getUser.mockResolvedValue({ data: { user: { id: "fixture-untrusted-user", email: "member@example.test" } }, error: { status: 401 } });
    expect(await getAccountSession()).toEqual({ status: "signed_out" });
  });
  it("denies a missing session", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null });
    expect(await getVerifiedSession()).toBe("signed_out");
  });
  it.each([{ name: "AuthSessionMissingError" }, { status: 401 }, { status: 403 }, { status: 400 }])("denies expired, revoked and invalid sessions", async (error) => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "fixture-untrusted-user" } }, error });
    expect(await getVerifiedSession()).toBe("signed_out");
  });
  it("does not authorize when verification is unavailable", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: { status: 503 } });
    expect(await getVerifiedSession()).toBe("unavailable");
    mocks.createClient.mockRejectedValue(new Error("fixture-private-config"));
    expect(await getVerifiedSession()).toBe("unavailable");
  });
});
