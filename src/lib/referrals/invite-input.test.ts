import { describe, expect, it } from "vitest";
import { normaliseAuMobile, referralInviteSchema } from "./invite-input";

// The friend's form (Bring a friend v2, 17 Dec): Australian mobiles only, stored as +614XXXXXXXX so the sync can
// match them against the gym's list; names follow the same letters rule as before.
describe("normaliseAuMobile", () => {
  it.each(["0412 345 678", "+61 412 345 678", "61412345678", "(04) 1234 5678", "0412-345-678", "412345678",
    "+61 (0)412 345 678", "+61 0412 345 678", "0061 412 345 678", "\u202A0412 345 678\u202C", "\u200E+61 412 345 678"])("reads %j", (raw) => {
    expect(normaliseAuMobile(raw)).toBe("+61412345678");
  });
  it.each(["03 9123 4567", "+44 7700 900123", "0412", "04123456789", "", "0412 345 67x"])("refuses %j", (raw) => {
    expect(normaliseAuMobile(raw)).toBeNull();
  });
});

// Review, 18 Dec: an iPhone types O’Brien with a curly apostrophe, and some keyboards send accents as two characters.
describe("friend names as phones type them", () => {
  const good = { code: "abcdefgh", firstName: "Alex", lastName: "Ng", email: "alex@example.com", mobile: "0412 345 678", consent: true, website: "" };
  it("reads a curly apostrophe and a split accent", () => {
    const parsed = referralInviteSchema.parse({ ...good, firstName: "Jose\u0301", lastName: "O’Brien" });
    expect([parsed.firstName, parsed.lastName]).toEqual(["Jos\u00e9", "O'Brien"]);
  });
});

describe("referralInviteSchema", () => {
  const good = { code: "abcdefgh", firstName: " Alex ", lastName: "Ng", email: " Alex@Example.COM ", mobile: "0412 345 678", consent: true, website: "" };
  it("cleans a good form", () => {
    expect(referralInviteSchema.parse(good)).toEqual({
      code: "ABCDEFGH", firstName: "Alex", lastName: "Ng", email: "alex@example.com", mobile: "+61412345678", consent: true, website: "",
    });
  });
  it.each([
    ["firstName", { firstName: "4lex" }],
    ["firstName", { firstName: "A".repeat(41) }],
    ["lastName", { lastName: "" }],
    ["email", { email: "not-an-email" }],
    ["mobile", { mobile: "03 9123 4567" }],
    ["consent", { consent: false }],
    ["code", { code: "short" }],
  ])("refuses a bad %s", (field, change) => {
    const result = referralInviteSchema.safeParse({ ...good, ...change });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path[0]).toBe(field);
  });
  it("refuses anything extra", () => {
    expect(referralInviteSchema.safeParse({ ...good, memberId: "x" }).success).toBe(false);
  });
});
