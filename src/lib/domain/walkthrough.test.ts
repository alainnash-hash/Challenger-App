import { describe, expect, it, vi } from "vitest";
import { SAMPLE_BOARD, SCENES, SEEN_KEY, SLOW, TOTAL_MS, readSeen, step, writeSeen } from "./walkthrough";

describe("the scenes", () => {
  it("are the season rules, in order, in Evan's words, with how points are earned after the singlet (Nash, 7 Dec)", () => {
    expect(SCENES.map((scene) => scene.id)).toEqual(["season", "checkin", "goals", "points", "challenge", "holiday", "board", "share"]);
    expect(SCENES.map((scene) => scene.caption)).toEqual([
      "Summer Survivor: 6 weeks, Mon 7 Dec to Sun 17 Jan.",
      "Join, then just train. Every gym or recovery visit counts automatically.",
      "Hit 20 sessions AND 600 points to earn the AHP Survivor singlet.",
      "How you earn points: every visit counts, and some count for more.",
      "One challenge a week, 50 points each.",
      "Away? Switch on holiday mode and log a 20-minute workout.",
      "Climb the board. Top 5 at the end win an AHP duffle bag.",
      "Share your progress and tag @assethp #summersurvivor.",
    ]);
    expect(SCENES[4]!.detail).toBe("Week 1, Summer Benchmark: enter your 1,000 m row time.");
  });

  it("run for about a minute in all (slowed on Nash's word), each long enough to read, the singlet longest", () => {
    expect(TOTAL_MS).toBe(66_000);
    for (const scene of SCENES) expect(scene.ms).toBeGreaterThanOrEqual(7000);
    expect(SCENES.find((scene) => scene.id === "goals")!.ms).toBe(10_000);
    expect(Math.max(...SCENES.map((scene) => scene.ms))).toBe(10_000);
    expect(SLOW).toBe(1.5);
  });

  it("ends by saying the singlet is waiting", () => {
    expect(SCENES.at(-1)!.detail).toBe("Your singlet is waiting.");
  });

  it("step forward and back, stopping at both ends", () => {
    expect(step(0, -1)).toBe(0);
    expect(step(0, 1)).toBe(1);
    expect(step(7, 1)).toBe(7);
    expect(step(7, -1)).toBe(6);
  });

  it("use only made-up names on the sample board", () => {
    expect(SAMPLE_BOARD).toHaveLength(5);
    expect(SAMPLE_BOARD.map((row) => row.rank)).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("remembering it was watched or put away", () => {
  const memory = () => {
    const data = new Map<string, string>();
    return { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) };
  };

  it("starts unseen, then remembers seen and dismissed", () => {
    const storage = memory();
    expect(readSeen(storage)).toBeNull();
    writeSeen("dismissed", storage);
    expect(readSeen(storage)).toBe("dismissed");
    writeSeen("seen", storage);
    expect(readSeen(storage)).toBe("seen");
    expect(storage.getItem(SEEN_KEY)).toBe("seen");
  });

  it("ignores anything it didn't write", () => {
    const storage = memory();
    storage.setItem(SEEN_KEY, "yes please");
    expect(readSeen(storage)).toBeNull();
  });

  it("falls back to unseen (so the card shows) when storage is blocked", () => {
    const blocked = { getItem: vi.fn(() => { throw new Error("SecurityError"); }), setItem: vi.fn(() => { throw new Error("QuotaExceededError"); }) };
    expect(readSeen(blocked)).toBeNull();
    expect(() => writeSeen("seen", blocked)).not.toThrow();
    expect(readSeen(undefined)).toBeNull();
  });
});
