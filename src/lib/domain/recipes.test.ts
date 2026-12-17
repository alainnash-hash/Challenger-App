import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Recipe } from "@/types/recipe";
import { dubaiChocCreamOfRice } from "@/content/recipes/dubai-choc-cream-of-rice";
import { recipeBySlug, recipes } from "@/content/recipes";
import { latestRecipe, recipeChips, recipeEyebrow, recipeShareMessage, recipeShareResult } from "./recipes";

const recipe = (slug: string, extra: Partial<Recipe> = {}): Recipe => ({
  slug, title: slug, series: "FUEL THE ASSET", sourceUrl: "https://example.test/", summary: "s", ingredients: [], steps: [], ...extra,
});

describe("the recipes in the app", () => {
  // The four FUEL THE ASSET episodes (Nash, 17 Dec: "add the other 3"), in episode order.
  it("has all four episodes, in episode order", () => {
    expect(recipes.map((entry) => [entry.episode, entry.slug])).toEqual([
      [1, "baklava-cream-of-rice"], [2, "asset-sausages"], [3, "dubai-choc-cream-of-rice"], [4, "rizogalo"],
    ]);
    expect(recipes.every((entry) => entry.series === "FUEL THE ASSET" && entry.sourceUrl.startsWith("https://www.instagram.com/p/"))).toBe(true);
  });
  // Approx. macros per serve, the same estimates as the gym website (Jimmy, 17 Dec).
  it("carries the website's macro estimates, each with what it's based on", () => {
    expect(recipeBySlug("baklava-cream-of-rice")?.macros).toEqual({ kcal: 490, protein: 27, carbs: 85, fat: 4 });
    expect(recipeBySlug("dubai-choc-cream-of-rice")?.macros).toEqual({ kcal: 500, protein: 32, carbs: 78, fat: 6 });
    expect(recipeBySlug("rizogalo")?.macros).toEqual({ kcal: 455, protein: 30, carbs: 75, fat: 4 });
    for (const entry of recipes.filter((item) => !item.partner)) expect(entry.macrosBasis, entry.slug).toBeTruthy();
    expect(recipeBySlug("rizogalo")?.serves).toBe(10);
  });
  // Ep 2 is a product, not a recipe: no method. The offer is the caption's (Nash, 17 Dec).
  it("has the Berto's sausages as a partner product, with no method and the caption's two offers", () => {
    const sausages = recipeBySlug("asset-sausages")!;
    expect(sausages.steps).toEqual([]);
    expect(sausages.partner?.per100g).toEqual({ protein: 22, fat: 5 });
    expect(sausages.partner?.offer).toEqual([
      "New members: grab a unique code from Ralph at Berto's and bring it in when you sign up to claim a free week.",
      "Members: spend $100 or more at Berto's and show your Asset membership for $15 off.",
    ]);
  });
  it("has Dubai Choc Cream of Rice as built from Nash's prompt", () => {
    expect(recipeBySlug("dubai-choc-cream-of-rice")).toBe(dubaiChocCreamOfRice);
    expect(recipeBySlug("nothing")).toBeUndefined();
    expect(dubaiChocCreamOfRice).toMatchObject({
      title: "Dubai Choc Cream of Rice", series: "FUEL THE ASSET", episode: 3, chef: "Johnny", serves: 1, timeMinutes: 15,
      sourceUrl: "https://www.instagram.com/p/DgCWBaKhMeE/",
    });
    expect(dubaiChocCreamOfRice.ingredients).toHaveLength(7);
    expect(dubaiChocCreamOfRice.steps).toHaveLength(8);
    expect(dubaiChocCreamOfRice.tips).toHaveLength(2);
    expect(dubaiChocCreamOfRice.ingredients.filter((ingredient) => ingredient.optional).map((ingredient) => ingredient.item)).toEqual(["Pistachios, chopped"]);
  });
  it("has a photo from the episode on every page, each file in public/recipes, with alt text", () => {
    const pub = (src: string) => join(process.cwd(), "public", src);
    for (const r of recipes) {
      expect(r.photo, r.slug).toBeDefined();
      for (const src of [r.photo!.src, r.photo!.thumb, r.secondPhoto?.src].filter(Boolean) as string[]) {
        expect(src, r.slug).toMatch(/^\/recipes\/[a-z-]+\.webp$/);
        expect(existsSync(pub(src)), src).toBe(true);
      }
      expect(r.photo!.alt.length, r.slug).toBeGreaterThan(20);
      if (r.secondPhoto) expect(r.secondPhoto.alt.length, r.slug).toBeGreaterThan(20);
    }
  });

  it("never uses the shot of the butcher's display, which shows a price card", () => {
    const srcs = recipes.flatMap((r) => [r.photo?.src, r.photo?.thumb, r.secondPhoto?.src]);
    expect(srcs.filter((s) => s?.includes("display"))).toEqual([]);
  });

  it("has a unique slug each", () => {
    expect(new Set(recipes.map((entry) => entry.slug)).size).toBe(recipes.length);
  });
});

describe("the latest recipe", () => {
  it("is the one with the highest episode", () => {
    expect(latestRecipe([recipe("a", { episode: 2 }), recipe("b", { episode: 5 }), recipe("c", { episode: 3 })])?.slug).toBe("b");
  });
  it("ranks recipes without an episode last, and takes the later entry on a tie", () => {
    expect(latestRecipe([recipe("a", { episode: 1 }), recipe("b")])?.slug).toBe("a");
    expect(latestRecipe([recipe("a", { episode: 4 }), recipe("b", { episode: 4 })])?.slug).toBe("b");
    expect(latestRecipe([recipe("only")])?.slug).toBe("only");
  });
  it("is nothing when there are no recipes", () => {
    expect(latestRecipe([])).toBeUndefined();
  });
});

describe("recipe labels", () => {
  it("writes the eyebrow and the chips from the recipe", () => {
    expect(recipeEyebrow(dubaiChocCreamOfRice)).toBe("FUEL THE ASSET · EP 3");
    expect(recipeChips(dubaiChocCreamOfRice)).toEqual(["Serves 1", "~15 min", "By Johnny"]);
  });
  it("leaves out what the recipe doesn't say", () => {
    expect(recipeEyebrow(recipe("x"))).toBe("FUEL THE ASSET");
    expect(recipeChips(recipe("x", { chef: "Sam" }))).toEqual(["By Sam"]);
    expect(recipeChips(recipe("x"))).toEqual([]);
  });
});

describe("what the share route answered", () => {
  it("reads the contract: claimed, already, invalid and signed out", () => {
    expect(recipeShareResult(200, { result: "claimed", points: 10 })).toEqual({ kind: "claimed", points: 10 });
    expect(recipeShareResult(200, { result: "already", points: 0 })).toEqual({ kind: "already" });
    expect(recipeShareResult(400, { error: "invalid" })).toEqual({ kind: "invalid" });
    expect(recipeShareResult(401, null)).toEqual({ kind: "signed_out" });
    expect(recipeShareResult(429, null)).toEqual({ kind: "limited" });
  });
  it("shows the points the route gave, never a number of its own", () => {
    expect(recipeShareMessage({ kind: "claimed", points: 10 }).text).toBe("+10 added");
    expect(recipeShareMessage({ kind: "claimed", points: 15 }).text).toBe("+15 added");
    expect(recipeShareMessage({ kind: "claimed" }).text).toBe("Points added");
    expect(recipeShareMessage({ kind: "already" }).text).toBe("Already counted for this recipe");
    expect(recipeShareMessage({ kind: "claimed", points: 10 }).tone).toBe("good");
  });
  it("never reports points added for an answer it doesn't understand", () => {
    for (const [status, body] of [[500, null], [200, null], [200, "claimed"], [200, {}], [200, { result: "other" }], [404, { result: "claimed", points: 10 }], [403, {}]] as const) {
      expect(recipeShareResult(status, body)).toEqual({ kind: "unavailable" });
    }
    expect(recipeShareMessage({ kind: "unavailable" }).text).toBe("That didn’t go through. Please try again.");
  });
  it("drops points that aren't a whole non-negative number instead of showing them", () => {
    for (const points of [-5, 1.5, "10", null, NaN, Infinity]) {
      expect(recipeShareResult(200, { result: "claimed", points })).toEqual({ kind: "claimed" });
    }
  });
  it("tells signed-out and rate-limited members what to do, in plain words", () => {
    expect(recipeShareMessage({ kind: "signed_out" }).text).toBe("Sign in to add your points.");
    expect(recipeShareMessage({ kind: "limited" }).text).toBe("That’s a lot at once. Please wait a minute.");
    expect(recipeShareMessage({ kind: "invalid" }).text).toBe("That didn’t look right. Please try again.");
  });
});
