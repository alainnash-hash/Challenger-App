import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { RecipeCard } from "@/components/recipes/recipe-card";
import { recipeBySlug, recipes } from "@/content/recipes";
import { getAccountSession } from "@/lib/auth/session";

type Props = { params: Promise<{ slug: string }> };

// Recipes are built into the app: one page each, and any other slug is a 404.
// Members only (Jimmy/Nash, 4 Dec): signed-out visitors go to sign in, like Account.
export const dynamicParams = false;
export const generateStaticParams = () => recipes.map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  // No recipe name in the page head for someone who is about to be sent to sign in.
  if ((await getAccountSession()).status === "signed_out") return {};
  const recipe = recipeBySlug((await params).slug);
  return recipe ? { title: recipe.title, description: recipe.summary } : {};
}

export default async function RecipePage({ params }: Props) {
  if ((await getAccountSession()).status === "signed_out") redirect("/join");
  const recipe = recipeBySlug((await params).slug);
  if (!recipe) notFound();
  return <RecipeCard recipe={recipe} />;
}
