// FUEL THE ASSET recipes are built into the app (src/content/recipes), not read
// from the database. Shape from Nash's recipe-card prompt.
export type Ingredient = {
  item: string;
  amount?: string;      // free text, e.g. "80–85 g"
  note?: string;        // e.g. "optional", "to taste"
  optional?: boolean;
};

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
  macros?: { kcal: number; protein: number; carbs: number; fat: number } | null;
};
