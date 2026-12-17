import type { Recipe } from "@/types/recipe";

// FUEL THE ASSET, episode 1, made by Johnny. Quantities and method exactly as said
// in the video (Nash's recipe notes, 17 Dec). Johnny gives no whey, filo or honey
// amount, so those read "e.g.". Macros are estimates, the same as the gym website
// (Jimmy, 17 Dec).
export const baklavaCreamOfRice: Recipe = {
  slug: "baklava-cream-of-rice",
  title: "Baklava Cream of Rice",
  series: "FUEL THE ASSET",
  episode: 1,
  chef: "Johnny",
  sourceUrl: "https://www.instagram.com/p/DetTyfuBPAz/",
  summary: "A traditional Greek dessert, baklava, turned into a macro-friendly cream of rice.",
  serves: 1,
  ingredients: [
    { item: "Rice flour", amount: "85 g", note: "any brand" },
    { item: "Water", amount: "425 g", note: "boiled, 5:1 water to rice flour" },
    { item: "Per4m Baklava whey protein", amount: "e.g. 30 g", note: "as much as fits your macros" },
    { item: "Filo pastry", amount: "e.g. 15 g", note: "weighed" },
    { item: "Potassium salt", amount: "about 2 g" },
    { item: "Walnuts, crushed or broken up", optional: true },
    { item: "Organic honey", amount: "a drizzle, e.g. 1 tsp" },
  ],
  steps: [
    "Weigh some filo pastry and bake it at 180°C until golden while you make the cream of rice.",
    "Boil the water to 100°C. A kettle is best, better than microwaving the cream of rice.",
    "Weigh 85 g rice flour into a stainless steel bowl.",
    "Slowly pour in 425 g of boiling water, whisking to get rid of the clumps.",
    "Keep mixing until it thickens to a cake-batter consistency.",
    "Stir in the Baklava whey (as much as fits your macros) and about 2 g potassium salt.",
    "Take the filo out of the oven and crumble it over the top.",
    "Optional: add walnuts like a Greek baklava (toast them if you like). They add fat, so skip them if you're tracking.",
    "Finish with a drizzle of organic honey. Good pre-workout.",
  ],
  tips: [
    "The macros are completely adjustable: use more or less protein, or cut the walnuts for less fat, to fit your plan.",
  ],
  macros: { kcal: 490, protein: 27, carbs: 85, fat: 4 },
  macrosBasis: "85 g rice flour, 30 g whey, 15 g filo and 1 tsp honey. With 10 g walnuts: about 555 kcal, 29 g protein, 86 g carbs, 10 g fat.",
  photo: { src: "/recipes/baklava-cream-of-rice.webp", thumb: "/recipes/baklava-cream-of-rice-thumb.webp",
    alt: "Baklava cream of rice in a steel bowl, topped with crumbled golden filo, walnuts and honey" },
  secondPhoto: { src: "/recipes/baklava-cream-of-rice-ingredients.webp", place: "ingredients",
    alt: "The ingredients: rice flour, Celtic sea salt, filo pastry, Per4m Baklava whey and organic honey" },
};
