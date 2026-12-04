import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { recipeChips, recipeEyebrow } from "@/lib/domain/recipes";
import type { Recipe } from "@/types/recipe";

// The FUEL THE ASSET card on Home: the newest recipe, in the Survivor teal.
// The whole card opens the recipe page.
export function RecipeHomeCard({ recipe }: { recipe: Recipe }) {
  // "By Johnny" and "~15 min" (the serves chip is for the recipe page).
  const meta = recipeChips(recipe).filter((chip) => !chip.startsWith("Serves"));
  return (
    <Link className="fuel-card" href={`/recipes/${recipe.slug}`}>
      <span className="fuel-eyebrow">{recipeEyebrow(recipe)}</span>
      <span className="fuel-title">{recipe.title}</span>
      <span className="fuel-meta">{meta.join(" · ")}</span>
      <ChevronRight className="fuel-go" size={22} aria-hidden="true" />
    </Link>
  );
}
