import { describe, expect, it } from "vitest";
import { welcomeCopy } from "./welcome";

// Nash's welcome brief: the summer words until 26 Jan 2027 (Sydney), then the year-round ones, with no one changing anything.
describe("welcome copy", () => {
  it("is the summer copy up to 25 Jan 2027 23:59 in Sydney", () => {
    const copy = welcomeCopy(Date.parse("2027-01-25T23:59:00+11:00"));
    expect(copy.lines.map((line) => line.map((part) => part.text).join(""))).toEqual(["Survive the summer.", "Earn your rewards."]);
    expect(copy.lines[0]!.find((part) => part.accent)?.text).toBe("summer");
    expect(copy.join).toBe("Join Summer Survivor");
  });

  it("is the year-round copy from 26 Jan 2027 00:00 in Sydney", () => {
    const copy = welcomeCopy(Date.parse("2027-01-26T00:00:00+11:00"));
    expect(copy.lines.map((line) => line.map((part) => part.text).join(""))).toEqual(["Train. Earn.", "Get rewarded."]);
    expect(copy.lines[1]!.find((part) => part.accent)?.text).toBe("rewarded");
    expect(copy.join).toBe("Join AHP Rewards");
  });

  it("is the summer copy today (7 Dec 2026)", () => {
    expect(welcomeCopy(Date.parse("2026-12-07T09:00:00+11:00")).join).toBe("Join Summer Survivor");
  });
});
