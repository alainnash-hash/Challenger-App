// FUEL THE ASSET recipes are built into the app (src/content/recipes), not read
// from the database. Shape from Nash's recipe-card prompt.
export type Ingredient = {
  item: string;
  amount?: string;      // free text, e.g. "80–85 g"
  note?: string;        // e.g. "optional", "to taste"
  optional?: boolean;
};

// Only the numbers the episode gave: a missing value means "not stated", never 0.
export type Macros = { kcal?: number; protein?: number; carbs?: number; fat?: number };

// An episode about a product made by a partner (Ep 2, Berto's sausages): no method,
// nothing to make, so no "I made it" points either.
export type PartnerProduct = {
  name: string;          // "Berto's Butchery"
  contents: string;      // what's in it, in words
  per100g: Macros;
  offer?: string[];   // left out until Nash confirms the offer is running
};

// Stills from Johnny's videos, food and hands only (Nash via Jimmy, 17 Dec), sized for phones in public/recipes.
export type RecipePhoto = { src: string; alt: string };

export type Recipe = {
  slug: string;
  title: string;
  series: string;       // "FUEL THE ASSET"
  episode?: number;
  chef?: string;
  sourceUrl: string;
  summary: string;
  serves?: number;
  timeMinutes?: number;
  ingredients: Ingredient[];
  steps: string[];
  tips?: string[];
  macros?: Macros | null;
  // Approximate macros per serve and the amounts they assume (Jimmy, 17 Dec: the same
  // estimates as the gym website, from standard food values).
  macrosBasis?: string;
  partner?: PartnerProduct;
  photo?: RecipePhoto & { thumb: string };                          // the hero, and the small square on cards
  secondPhoto?: RecipePhoto & { place: "ingredients" | "method" };  // shown at the top of ingredients or after the method
};
