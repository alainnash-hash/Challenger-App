import { describe, expect, it } from "vitest";
import { signupList, type SignupInputs } from "./signups";

// Brief B (Jimmy, 10 Dec; Nash: "good on all"): every Rewards login and where it is stuck.
const user = (id: string, createdAt: string, lastSignInAt: string | null, email = `${id}@example.test`) => ({ id, email, createdAt, lastSignInAt });
const base: SignupInputs = {
  season: { id: "s1", name: "Summer Survivor" },
  users: [
    user("a", "2026-12-01T00:00:00.000Z", null),
    user("b", "2026-12-02T00:00:00.000Z", "2026-12-02T01:00:00.000Z"),
    user("c", "2026-12-03T00:00:00.000Z", "2026-12-03T01:00:00.000Z"),
    user("d", "2026-12-04T00:00:00.000Z", "2026-12-04T01:00:00.000Z"),
    user("e", "2026-12-05T00:00:00.000Z", "2026-12-05T01:00:00.000Z"),
  ],
  members: [
    { id: "mb", authUserId: "b", memberNumber: null, linkedAt: null, staff: false },
    { id: "mc", authUserId: "c", memberNumber: "ASSE0003", linkedAt: "2026-12-03T02:00:00.000Z", staff: false },
    { id: "md", authUserId: "d", memberNumber: "ASSE0004", linkedAt: "2026-12-04T02:00:00.000Z", staff: false },
    { id: "me", authUserId: "e", memberNumber: "asse0005", linkedAt: "2026-12-05T02:00:00.000Z", staff: true },
  ],
  joined: [{ memberId: "md", joinedAt: "2026-12-07T00:00:00.000Z" }, { memberId: "me", joinedAt: "2026-12-07T01:00:00.000Z" }],
  nonCompetitors: ["ASSE0004"],
};

describe("the sign-ups list", () => {
  it("puts every login in exactly one state, newest first, with counts", () => {
    const list = signupList(base);
    expect(list.accounts.map((row) => [row.email, row.state])).toEqual([
      ["e@example.test", "joined"],
      ["d@example.test", "joined"],
      ["c@example.test", "linked_not_joined"],
      ["b@example.test", "signed_in_unlinked"],
      ["a@example.test", "code_requested"],
    ]);
    expect(list.counts).toEqual({ code_requested: 1, signed_in_unlinked: 1, linked_not_joined: 1, joined: 2 });
    expect(list.season).toEqual({ name: "Summer Survivor" });
  });
  it("gives the dates and the member number only once linked", () => {
    const [e, d, c, b, a] = signupList(base).accounts;
    expect(a).toEqual({ email: "a@example.test", state: "code_requested", createdAt: "2026-12-01T00:00:00.000Z", lastSignInAt: null,
      linkedAt: null, joinedAt: null, memberNumber: null, coach: false });
    expect(b).toMatchObject({ lastSignInAt: "2026-12-02T01:00:00.000Z", memberNumber: null, linkedAt: null });
    expect(c).toMatchObject({ memberNumber: "ASSE0003", linkedAt: "2026-12-03T02:00:00.000Z", joinedAt: null });
    expect(d).toMatchObject({ joinedAt: "2026-12-07T00:00:00.000Z" });
    expect(e).toMatchObject({ memberNumber: "asse0005" });
  });
  it("marks coaches: staff, or on the not-competing list (any case)", () => {
    const coach = Object.fromEntries(signupList(base).accounts.map((row) => [row.email, row.coach]));
    expect(coach).toEqual({ "a@example.test": false, "b@example.test": false, "c@example.test": false, "d@example.test": true, "e@example.test": true });
  });
  it("a linked member counts as linked even before a recorded sign-in, and a member row without a number isn't linked", () => {
    const list = signupList({ ...base, users: [user("c", "2026-12-03T00:00:00.000Z", null), user("b", "2026-12-02T00:00:00.000Z", null)],
      members: [base.members[1]!, { ...base.members[0]!, linkedAt: "2026-12-02T02:00:00.000Z" }] });
    expect(list.accounts.map((row) => row.state)).toEqual(["linked_not_joined", "code_requested"]);
  });
  it("with no season, nobody has joined", () => {
    const list = signupList({ ...base, season: null, joined: [] });
    expect(list.season).toBeNull();
    expect(list.counts.joined).toBe(0);
    expect(list.counts.linked_not_joined).toBe(3);
  });
});
