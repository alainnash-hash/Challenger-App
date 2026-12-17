import type { Recipe } from "@/types/recipe";

// FUEL THE ASSET, episode 4, made by Johnny: meal prep for 10. Per-serve protein,
// carbs and fat as Johnny gives them; Jimmy's cross-check (about 31/76/3) agrees, so
// no "to be confirmed" (17 Dec). Calories as on the gym website.
// The milk and condensed milk amounts aren't said; the video shows 2 bottles and 1 tin.
export const rizogalo: Recipe = {
  slug: "rizogalo",
  title: "Rizogalo",
  series: "FUEL THE ASSET",
  episode: 4,
  chef: "Johnny",
  sourceUrl: "https://www.instagram.com/p/DgetCmOBi57/",
  summary: "A high-protein twist on rizogalo, the traditional Greek rice pudding. Meal prep for the week.",
  serves: 10,
  ingredients: [
    { item: "Medium-grain white rice", amount: "500 g" },
    { item: "Water", amount: "4–5 cups" },
    { item: "Rokeby FitMilk", amount: "2 bottles in the video" },
    { item: "Skim sweetened condensed milk", amount: "1 tin in the video" },
    { item: "Per4m White Chocolate whey protein", amount: "185 g" },
    { item: "Cinnamon sticks", amount: "a few" },
    { item: "Ground cinnamon", amount: "to top" },
  ],
  steps: [
    "Weigh 500 g of medium-grain white rice and wash it.",
    "Add 4–5 cups of water with the cinnamon sticks and bring to the boil.",
    "Once the rice has absorbed all the water, pour in the milk (keep some back for later) and bring it back to the boil.",
    "When it starts getting thick, stir in the skim condensed milk to make it creamier.",
    "Keep stirring the whole time so the rice doesn't stick to the bottom and burn.",
    "Blend the rest of the milk with 185 g of protein powder (shaker or blender).",
    "Once the rice is thick, stir the protein mix through.",
    "Let it cool, split it into 10 even portions, top with ground cinnamon and refrigerate.",
  ],
  tips: ["High protein, and an alternative to your cream of rice."],
  macros: { kcal: 455, protein: 30, carbs: 75, fat: 4 },
  macrosBasis: "1 of 10 serves, with Johnny's own numbers.",
  photo: { src: "/recipes/rizogalo.webp", thumb: "/recipes/rizogalo-thumb.webp",
    alt: "A portion of rizogalo in a glass meal-prep container, topped with ground cinnamon" },
  secondPhoto: { src: "/recipes/rizogalo-cinnamon.webp", place: "method",
    alt: "Sprinkling ground cinnamon over a portion of rizogalo" },
};
