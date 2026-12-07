import { describe, expect, it } from "vitest";
import { singletDay, singletPhase, singletSaved } from "./singlet-preorder";

describe("the singlet pre-order states", () => {
  it("is in one of four states: join, pick, saved (changeable) or locked", () => {
    expect(singletPhase({ joined: false, size: null, locked: false })).toBe("join");
    expect(singletPhase({ joined: false, size: "mens-m", locked: true })).toBe("join");
    expect(singletPhase({ joined: true, size: null, locked: false })).toBe("pick");
    // A first pick after the cut-off is still taken.
    expect(singletPhase({ joined: true, size: null, locked: true })).toBe("pick");
    expect(singletPhase({ joined: true, size: "womens-m", locked: false })).toBe("saved");
    expect(singletPhase({ joined: true, size: "womens-m", locked: true })).toBe("locked");
  });
  it("counts only 'saved' as saved", () => {
    expect(singletSaved("saved")).toBe(true);
    for (const outcome of ["locked", "invalid", "not_joined", "not_current", "not_running", "not_linked", "limited", "unavailable", "size_saved", ""]) expect(singletSaved(outcome)).toBe(false);
  });
  it("writes the cut-off like 'Sun 10 Jan', without a comma, whatever the browser's habit", () => {
    expect(singletDay("2027-01-10")).toBe("Sun 10 Jan");
    expect(singletDay("2026-12-07")).toBe("Mon 7 Dec");
    expect(singletDay("2027-03-01")).toBe("Mon 1 Mar");
  });
});
