import type { Recipe } from "@/types/recipe";

// The newest recipe by episode number feeds the Home card. Recipes without an
// episode number rank below any that have one; a tie keeps the later entry in
// the list (the one added last).
export function latestRecipe(list: readonly Recipe[]): Recipe | undefined {
  return list.reduce<Recipe | undefined>((latest, recipe) => (
    latest === undefined || (recipe.episode ?? -1) >= (latest.episode ?? -1) ? recipe : latest
  ), undefined);
}

// "FUEL THE ASSET · EP 3"
export const recipeEyebrow = (recipe: Recipe) => `${recipe.series}${recipe.episode === undefined ? "" : ` · EP ${recipe.episode}`}`;

// The at-a-glance chips, only the ones the recipe has: "Serves 1", "~15 min", "By Johnny".
export function recipeChips(recipe: Recipe) {
  return [
    recipe.serves === undefined ? null : `Serves ${recipe.serves}`,
    recipe.timeMinutes === undefined ? null : `~${recipe.timeMinutes} min`,
    recipe.chef === undefined ? null : `By ${recipe.chef}`,
  ].filter((chip): chip is string => chip !== null);
}

// The points the share section advertises (Nash, 4 Dec: +10). It is only the
// promise in the copy: once a member taps Done, the message shows the points
// the route actually gave.
export const recipeShareOffer = 10;

// What POST /api/recipes/share answers (the contract with the route, built by
// Steve): 200 { result: "claimed" | "already", points }, 400 { error: "invalid" },
// 401 when signed out. Anything else, or a 200 that isn't one of those two,
// is "didn't go through": never shown as points added.
export type RecipeShareResult =
  | { kind: "claimed"; points?: number }
  | { kind: "already" }
  | { kind: "signed_out" }
  | { kind: "invalid" }
  | { kind: "limited" }
  | { kind: "unavailable" };

export function recipeShareResult(status: number, body: unknown): RecipeShareResult {
  if (status === 401) return { kind: "signed_out" };
  if (status === 400) return { kind: "invalid" };
  if (status === 429) return { kind: "limited" };
  if (status !== 200 || typeof body !== "object" || body === null) return { kind: "unavailable" };
  const { result, points } = body as { result?: unknown; points?: unknown };
  if (result === "already") return { kind: "already" };
  if (result !== "claimed") return { kind: "unavailable" };
  return typeof points === "number" && Number.isSafeInteger(points) && points >= 0 ? { kind: "claimed", points } : { kind: "claimed" };
}

export function recipeShareMessage(result: RecipeShareResult): { text: string; tone: "good" | "info" } {
  switch (result.kind) {
    case "claimed": return { text: result.points === undefined ? "Points added" : `+${result.points} added`, tone: "good" };
    case "already": return { text: "Already counted for this recipe", tone: "info" };
    case "signed_out": return { text: "Sign in to add your points.", tone: "info" };
    case "invalid": return { text: "That didn’t look right. Please try again.", tone: "info" };
    case "limited": return { text: "That’s a lot at once. Please wait a minute.", tone: "info" };
    case "unavailable": return { text: "That didn’t go through. Please try again.", tone: "info" };
  }
}
