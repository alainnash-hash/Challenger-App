import { describe, expect, it } from "vitest";
import { checkGoals, gamePlanMessage, gamePlanOutcomes, GOAL_MAX } from "./game-plan";

describe("checking the three goals", () => {
  it("takes three goals of 1 to 140 characters, trimmed", () => {
    expect(checkGoals(["  Squat 100 kg ", "Train 4x a week", "x".repeat(GOAL_MAX)])).toEqual({ ok: true, goals: ["Squat 100 kg", "Train 4x a week", "x".repeat(GOAL_MAX)] });
  });
  it("says which goal is wrong: empty, only spaces, or over 140", () => {
    expect(checkGoals(["a", "", "c"])).toEqual({ ok: false, field: 1 });
    expect(checkGoals(["a", "b", "   "])).toEqual({ ok: false, field: 2 });
    expect(checkGoals(["x".repeat(GOAL_MAX + 1), "b", "c"])).toEqual({ ok: false, field: 0 });
    expect(checkGoals(["a", "b"])).toEqual({ ok: false, field: 0 });
    expect(checkGoals([])).toEqual({ ok: false, field: 0 });
  });
});

describe("what the action's answers say", () => {
  it("is good news only for saved", () => {
    expect(gamePlanMessage("saved")).toEqual({ text: "Goals saved.", tone: "good" });
    expect(gamePlanOutcomes.filter((outcome) => gamePlanMessage(outcome).tone === "good")).toEqual(["saved"]);
  });
  it("says each refusal in words", () => {
    expect(gamePlanMessage("invalid").text).toBe("Write all three goals, up to 140 characters each.");
    expect(gamePlanMessage("not_joined").text).toBe("Join Survivor first");
    expect(gamePlanMessage("not_running").text).toBe("Summer Survivor isn’t running right now.");
    expect(gamePlanMessage("not_current").tone).toBe("info");
  });
  it("never shows an answer it doesn't know as saved", () => {
    expect(gamePlanMessage("something_new").text).toBe("That didn’t go through. Please try again.");
    expect(gamePlanMessage("__proto__").text).toBe("That didn’t go through. Please try again.");
  });
});
