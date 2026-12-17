import type { Recipe } from "@/types/recipe";

// FUEL THE ASSET, episode 3, made by Johnny. Quantities and method exactly as
// given in Nash's recipe prompt: nothing here is invented.
export const dubaiChocCreamOfRice: Recipe = {
  slug: "dubai-choc-cream-of-rice",
  title: "Dubai Choc Cream of Rice",
  series: "FUEL THE ASSET",
  episode: 3,
  chef: "Johnny",
  sourceUrl: "https://www.instagram.com/p/DgCWBaKhMeE/",
  summary: "The viral Dubai chocolate trend turned into a macro-friendly cream of rice.",
  serves: 1,
  timeMinutes: 15,
  ingredients: [
    { item: "Rice flour (cream of rice)", amount: "80–85 g", note: "adjust to your macros" },
    { item: "Water", amount: "5:1 water to rice flour (about 400–425 ml)", note: "boiled" },
    { item: "Dubai chocolate whey protein", amount: "30–40 g" },
    { item: "Kataifi pastry", amount: "a small handful" },
    { item: "Pistachios, chopped", amount: "a small handful", optional: true },
    { item: "Pistachio butter", amount: "to drizzle" },
    { item: "Celtic sea salt", amount: "a pinch" },
  ],
  steps: [
    "Spread the kataifi on a baking tray and toast at 180°C (air fryer or oven) while you make the cream of rice. Watch it so it doesn't burn — you want it golden and crunchy.",
    "Weigh 80–85 g rice flour into a bowl.",
    "Boil the water (100°C) and pour it in at a 5:1 ratio of water to rice flour.",
    "Whisk to get rid of lumps. You're after a cake-batter consistency.",
    "Once it starts to thicken, stir in 30–40 g of Dubai chocolate whey protein. Whey gives a creamier result than plant protein here.",
    "If the batter gets too thick, add a splash more water.",
    "Top with the toasted kataifi and chopped pistachios (optional — nuts add fat, so skip them if you're tracking tightly).",
    "Finish with a drizzle of pistachio butter and a pinch of sea salt.",
  ],
  tips: [
    "Use whey over plant protein for a creamier texture.",
    "Pistachios are optional — they add extra fat and calories.",
  ],
  // Estimates, the same as the gym website (Jimmy, 17 Dec); not stated in the video.
  macros: { kcal: 500, protein: 32, carbs: 78, fat: 6 },
  macrosBasis: "85 g rice flour, 35 g whey, 10 g kataifi and 1 tsp pistachio butter. With 10 g pistachios: about 555 kcal, 34 g protein, 81 g carbs, 10 g fat.",
  photo: { src: "/recipes/dubai-choc-cream-of-rice.webp", thumb: "/recipes/dubai-choc-cream-of-rice-thumb.webp",
    alt: "Dubai chocolate cream of rice in a steel bowl, topped with toasted kataifi, pistachios and pistachio butter" },
  secondPhoto: { src: "/recipes/dubai-choc-cream-of-rice-drizzle.webp", place: "method",
    alt: "Drizzling pistachio butter over the kataifi and pistachios" },
};
