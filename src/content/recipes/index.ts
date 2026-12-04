import type { Recipe } from "@/types/recipe";
import { dubaiChocCreamOfRice } from "./dubai-choc-cream-of-rice";

// Every recipe in the app. A new episode is one new file here plus a line below;
// the newest by episode number feeds the Home card (latestRecipe).
export const recipes: Recipe[] = [dubaiChocCreamOfRice];

export const recipeBySlug = (slug: string) => recipes.find((recipe) => recipe.slug === slug);
