import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isSingletSize, singletMessage, singletOutcomes, singletReached, singletSizeLabel, singletSizeValues } from "./singlet";

// The newest migration that (re)creates set_singlet_size: its body is the one the database runs.
const latestSingletMigration = () => {
  const dir = "supabase/migrations";
  const name = readdirSync(dir).filter((file) => file.endsWith(".sql")).sort().reverse()
    .find((file) => readFileSync(`${dir}/${file}`, "utf8").includes("function public.set_singlet_size("));
  return `${dir}/${name}`;
};

const season = { joined: true, week: 3, sessions: 21, target: 21 };

describe("singlet sizes", () => {
  it("are exactly the sizes the database accepts", () => {
    const migration = readFileSync("supabase/migrations/20261205120000_weekly_leaderboard.sql", "utf8");
    const inDatabase = (sql: string) => [...sql.matchAll(/'((?:mens|womens)-[a-z0-9]+)'/g)].map((match) => match[1]!);
    const check = migration.match(/add column singlet_size text\s+check \(([^;]*)\);/)![1]!;
    const fn = migration.match(/p_size not in \(([^)]*)\)/)![1]!;
    expect(new Set(inDatabase(check))).toEqual(new Set(singletSizeValues));
    expect(new Set(inDatabase(fn))).toEqual(new Set(singletSizeValues));
    expect(singletSizeValues).toHaveLength(13);
  });
  it("are checked before anything is sent, and read as words", () => {
    expect(isSingletSize("mens-xl")).toBe(true);
    expect(isSingletSize("womens-3xl")).toBe(false);
    expect(isSingletSize("mens-xl; drop table")).toBe(false);
    expect(isSingletSize(undefined)).toBe(false);
    expect(singletSizeLabel("womens-2xl")).toBe("Women’s 2XL");
    expect(singletSizeLabel("mens-s")).toBe("Men’s S");
  });
});

describe("reaching the target", () => {
  it("is the member's own count at the season's target, from week 1", () => {
    expect(singletReached(season)).toBe(true);
    expect(singletReached({ ...season, sessions: 25 })).toBe(true);
    expect(singletReached({ ...season, sessions: 20 })).toBe(false);
    expect(singletReached({ ...season, target: 12, sessions: 12 })).toBe(true);
  });
  it("needs the member to be in Survivor, and never counts the pre-season", () => {
    expect(singletReached({ ...season, joined: false })).toBe(false);
    expect(singletReached({ ...season, week: 0 })).toBe(false);
  });
});

describe("what set_singlet_size answered, in plain words", () => {
  it("maps every result the function can give", () => {
    expect(singletMessage("saved").text).toBe("Size saved.");
    expect(singletMessage("locked").text).toBe("Sizes are locked now, the order has gone in. Please ask reception if yours needs changing.");
    expect(singletMessage("invalid").text).toBe("Pick a size from the list.");
    expect(singletMessage("not_current").text).toBe("Your membership isn’t current, so Survivor is paused. Please see reception.");
    expect(singletMessage("not_linked").text).toBe("Link your membership first");
    expect(singletMessage("not_joined").text).toBe("Join Survivor first");
    expect(singletMessage("not_running").tone).toBe("info");
  });
  it("knows exactly the answers the pre-order function gives (and none of the old ones)", () => {
    expect([...singletOutcomes].sort()).toEqual(["invalid", "limited", "locked", "not_current", "not_joined", "not_linked", "not_running", "saved", "unavailable"]);
    // 'size_saved' and 'not_reached' are gone: the old word is no longer news, and nobody has to reach a target first.
    expect(singletMessage("size_saved").text).toBe("That didn’t go through. Please try again.");
    expect(singletMessage("not_reached").text).toBe("That didn’t go through. Please try again.");
  });
  it("says the save worked as good news and everything else as information", () => {
    expect(singletMessage("saved").tone).toBe("good");
    expect(singletOutcomes.filter((outcome) => singletMessage(outcome).tone === "good")).toEqual(["saved"]);
  });
  it("answers in the migration are the ones in the messages", () => {
    // The latest set_singlet_size body only (a migration can hold other functions too).
    const file = readFileSync(latestSingletMigration(), "utf8").replace(/--.*$/gm, "");
    const from = file.indexOf("function public.set_singlet_size");
    const sql = file.slice(from, file.indexOf("end $$;", from));
    const given = [...sql.matchAll(/'result', '(\w+)'/g)].map((match) => match[1]!);
    const last = sql.match(/then '(\w+)' else '(\w+)'/)!; // the final update: saved, or not_joined if no row was touched
    given.push(last[1]!, last[2]!);
    expect(new Set(given)).toEqual(new Set(["not_linked", "not_running", "invalid", "not_joined", "not_current", "locked", "saved"]));
    for (const result of given) expect(singletOutcomes, result).toContain(result);
  });
  it("keeps the same 13 sizes in the pre-order function", () => {
    const sql = readFileSync(latestSingletMigration(), "utf8");
    const list = sql.match(/p_size not in \(([^)]*)\)/)![1]!;
    expect(new Set([...list.matchAll(/'((?:mens|womens)-[a-z0-9]+)'/g)].map((match) => match[1]!))).toEqual(new Set(singletSizeValues));
  });
  it("treats an answer it doesn't know as 'didn't go through', never as saved", () => {
    expect(singletMessage("something_new").text).toBe("That didn’t go through. Please try again.");
    expect(singletMessage("__proto__").text).toBe("That didn’t go through. Please try again.");
  });
});
