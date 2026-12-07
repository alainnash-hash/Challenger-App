import { describe, expect, it } from "vitest";
import { isCoach } from "./coach";

// Staff "use app, never compete" (Nash, 8 Dec): only a clear "no" from i_compete() makes a coach on the member's own
// screens. An unreadable answer shows the usual screens (the database leaves coaches off the boards either way).
describe("isCoach", () => {
  it("is true only when i_compete() answered false without an error", () => {
    expect(isCoach({ data: false, error: null })).toBe(true);
    expect(isCoach({ data: true, error: null })).toBe(false);
    expect(isCoach({ data: false, error: { message: "down" } })).toBe(false);
    expect(isCoach({ data: null, error: null })).toBe(false);
    expect(isCoach(null)).toBe(false);
  });
});
