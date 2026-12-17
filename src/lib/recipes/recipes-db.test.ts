// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { migratedDb } from "../../../scripts/pglite-db.mjs";
import { recipes } from "@/content/recipes";

// FUEL THE ASSET (Nash, 17 Dec: "add the other 3"): every recipe in the app that offers the +10 for sharing has an
// active row, so the points button works; the partner product (Ep 2) has none, so it can never earn. Against the
// real migrations in PGlite.
let db: PGlite;
beforeAll(async () => { db = (await migratedDb()).db; }, 120_000);

describe("recipes that can earn points", () => {
  it("are exactly the app's recipes, and not the partner product", async () => {
    const rows = (await db.query<{ slug: string; title: string; episode: number; points: number; active: boolean }>(
      "select slug, title, episode, points, active from public.recipes order by episode")).rows;
    const sharable = recipes.filter((recipe) => !recipe.partner);
    expect(rows.map((row) => row.slug)).toEqual(sharable.map((recipe) => recipe.slug));
    for (const row of rows) {
      const recipe = sharable.find((entry) => entry.slug === row.slug)!;
      expect({ title: row.title, episode: row.episode, points: row.points, active: row.active }, row.slug)
        .toEqual({ title: recipe.title, episode: recipe.episode, points: 10, active: true });
    }
    expect(rows.some((row) => row.slug === "asset-sausages")).toBe(false);
  });
});
