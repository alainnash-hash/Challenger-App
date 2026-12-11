// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { emailOnFile, getCodeDeliveryEnv, getContactLookupEnv, sendSignInCode } from "./code-delivery";

const env = { GHL_API_KEY: "fixture-ghl-token", GHL_LOCATION_ID: "fixture-location", SUPABASE_AUTH_HOOK_SECRET: "v1,whsec_Zml4dHVyZQ==" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("GHL sign-in code delivery", () => {
  it("finds the contact by email, then emails the code to that contact", async () => {
    const send = vi.fn()
      .mockResolvedValueOnce(json({ contact: { id: "fixture-contact" }, matchingField: "contactId" }))
      .mockResolvedValueOnce(json({ conversationId: "c1", messageId: "m1" }));
    expect(await sendSignInCode("member@example.test", "123456", env, send)).toBe("sent");

    const [lookupUrl, lookup] = send.mock.calls[0] as [URL, RequestInit];
    expect(lookupUrl.origin + lookupUrl.pathname).toBe("https://services.leadconnectorhq.com/contacts/search/duplicate");
    expect(Object.fromEntries(lookupUrl.searchParams)).toEqual({ locationId: "fixture-location", email: "member@example.test" });
    expect(lookup.headers).toMatchObject({ Authorization: "Bearer fixture-ghl-token", Version: "v3" });

    const [messageUrl, message] = send.mock.calls[1] as [URL, RequestInit];
    expect(messageUrl.href).toBe("https://services.leadconnectorhq.com/conversations/messages");
    expect(message.method).toBe("POST");
    const body = JSON.parse(String(message.body));
    expect(body).toMatchObject({ type: "Email", contactId: "fixture-contact", status: "delivered", emailTo: "member@example.test" });
    expect(body.subject).toContain("123456");
    expect(body.html).toContain("123456");
  });
  it("sends nothing and creates no contact for an address the gym does not know", async () => {
    const send = vi.fn().mockResolvedValueOnce(json({ contact: null }));
    expect(await sendSignInCode("stranger@example.test", "123456", env, send)).toBe("unknown-contact");
    expect(send).toHaveBeenCalledOnce();
  });
  it.each([
    ["the lookup is refused", [json({ message: "fixture-private" }, 401)]],
    ["the lookup reply is unexpected", [json({ contact: { name: "no id" } })]],
    ["the send is refused", [json({ contact: { id: "c" } }), json({ message: "fixture-private" }, 400)]],
    ["the send reply is unexpected", [json({ contact: { id: "c" } }), json({ ok: true })]],
  ])("throws without the address or code when %s", async (_label, replies) => {
    const send = vi.fn();
    for (const reply of replies) send.mockResolvedValueOnce(reply);
    const error = await sendSignInCode("member@example.test", "123456", env, send).catch((reason: Error) => reason);
    expect(error).toBeInstanceOf(Error);
    expect(String(error)).not.toMatch(/member@example|123456|fixture-private/);
  });
  it("refuses anything but a 6 to 8 digit code before contacting GHL", async () => {
    const send = vi.fn();
    await expect(sendSignInCode("member@example.test", "<b>1</b>", env, send)).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });
  it("says whether the gym has an email on file, with the same lookup", async () => {
    const send = vi.fn().mockResolvedValueOnce(json({ contact: { id: "c" } })).mockResolvedValueOnce(json({ contact: null }));
    expect(await emailOnFile("member@example.test", env, send)).toBe(true);
    expect(await emailOnFile("stranger@example.test", env, send)).toBe(false);
    const [lookupUrl] = send.mock.calls[1] as [URL];
    expect(Object.fromEntries(lookupUrl.searchParams)).toEqual({ locationId: "fixture-location", email: "stranger@example.test" });
    const error = await emailOnFile("member@example.test", env, vi.fn().mockResolvedValueOnce(json({}, 500))).catch((reason: Error) => reason);
    expect(String(error)).not.toMatch(/member@example/);
  });
  it("has the lookup settings only when both GHL values are set", () => {
    expect(getContactLookupEnv(env)).toEqual({ GHL_API_KEY: "fixture-ghl-token", GHL_LOCATION_ID: "fixture-location" });
    expect(getContactLookupEnv({ GHL_API_KEY: "fixture-ghl-token" })).toBeNull();
    expect(getContactLookupEnv({ ...env, GHL_LOCATION_ID: "" })).toBeNull();
  });
  it("requires all three settings and a Standard Webhooks secret", () => {
    expect(() => getCodeDeliveryEnv({ ...env, GHL_API_KEY: "" })).toThrow("GHL_API_KEY");
    expect(() => getCodeDeliveryEnv({ ...env, SUPABASE_AUTH_HOOK_SECRET: "plain-secret" })).toThrow("SUPABASE_AUTH_HOOK_SECRET");
    expect(getCodeDeliveryEnv(env)).toEqual(env);
  });
});
