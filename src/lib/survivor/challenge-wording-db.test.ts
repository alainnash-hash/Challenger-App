// @vitest-environment node
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb } from "../../../scripts/pglite-db.mjs";
import { challengeRules } from "@/lib/domain/challenge-rules";

// Migration 20261211020000 (Nash, 11 Dec: "do 3 fixes"): the short line on three challenge cards, in line with
// challenge-rules.ts. Run here after every migration, then again on rows put back to the old text, as on live.
let db: PGlite;
const sql = readFileSync("supabase/migrations/20261211020000_challenge_card_wording.sql", "utf8");
const bodies = async () => Object.fromEntries((await db.query<{ week: number; body: string }>(
  `select sm.week, sm.body from public.season_missions sm join public.seasons s on s.id = sm.season_id
   where s.slug = 'summer-survivor-2026' and sm.archived_at is null order by sm.week`)).rows.map((row) => [row.week, row.body]));
const setBody = (week: number, body: string) => db.query(
  `update public.season_missions sm set body = $2 from public.seasons s
   where s.id = sm.season_id and s.slug = 'summer-survivor-2026' and sm.week = $1 and sm.archived_at is null`, [week, body]);

const old = {
  2: "12 exercises × 25 reps, 35-minute cap. Do it in the gym: your door scan that day counts.",
  4: "10,000 steps every day for 7 days.",
  6: "Set 3 goals for the next 8 weeks and book a check-in with a coach.",
};
const now = {
  2: "12 exercises, 25 of each, 35-minute cap. Do it in the gym: your door scan that day counts.",
  4: "10,000 steps on at least 5 of the 7 days.",
  6: "Set 3 goals for the next 8 weeks and book a check-in with a coach by Sun 17 Jan. The check-in itself can be later.",
};

beforeAll(async () => { db = (await migratedDb()).db; }, 120_000);

describe("challenge card wording, 11 Dec", () => {
  it("leaves the three cards on the new wording and the other three as they were", async () => {
    const after = await bodies();
    expect(after).toMatchObject(now);
    expect(after[1]).toContain("Row 1,000 m for time");
    expect(after[3]).toContain("4 of the 7 days");
    expect(after[5]).toContain("+150 more if they join by Sun 17 Jan");
  });

  it("changes the old wording, only once, and leaves a line staff have edited alone", async () => {
    for (const [week, body] of Object.entries(old)) await setBody(Number(week), body);
    await setBody(4, "Staff wrote this one.");
    await db.exec(sql);
    expect(await bodies()).toMatchObject({ 2: now[2], 4: "Staff wrote this one.", 6: now[6] });
    await setBody(4, old[4]);
    await db.exec(sql);
    await db.exec(sql);
    expect(await bodies()).toMatchObject(now);
  });

  it("agrees with the full rules in challenge-rules.ts", () => {
    expect(challengeRules["The Summer K"]!.todo[0]).toContain("at least 5 of the 7 days");
    expect(challengeRules["Christmas Countdown 25"]!.todo[0]).toContain("25 of each");
    expect(challengeRules["2027 Game Plan"]!.todo[1]).toContain("by Sunday 17 January");
  });
});
