import type { Recipe } from "@/types/recipe";
import { assetSausages } from "./asset-sausages";
import { baklavaCreamOfRice } from "./baklava-cream-of-rice";
import { dubaiChocCreamOfRice } from "./dubai-choc-cream-of-rice";
import { rizogalo } from "./rizogalo";

// Every recipe in the app, in episode order. A new episode is one new file here plus
// a line below; the newest by episode number feeds the Home card (latestRecipe).
export const recipes: Recipe[] = [baklavaCreamOfRice, assetSausages, dubaiChocCreamOfRice, rizogalo];

export const recipeBySlug = (slug: string) => recipes.find((recipe) => recipe.slug === slug);
