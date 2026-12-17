import type { Recipe } from "@/types/recipe";

// FUEL THE ASSET, episode 2: not a recipe. Ralph at Berto's Butchery makes the
// "Asset Sausages", bought in store. Nutrition as stated in the video (Nash's recipe
// notes, 17 Dec). One spice in the video isn't clear, so it's left as "spices". The
// free week / $15 off offer stays out until Nash confirms it (Jimmy, 17 Dec).
export const assetSausages: Recipe = {
  slug: "asset-sausages",
  title: "Asset Sausages x Berto's Butchery",
  series: "FUEL THE ASSET",
  episode: 2,
  sourceUrl: "https://www.instagram.com/p/De_U1KABnaH/",
  summary: "High-protein sausages made for Asset by Ralph at Berto's Butchery. Buy them in store.",
  ingredients: [],
  steps: [],
  partner: {
    name: "Berto's Butchery",
    contents: "Grass-fed lean chuck and brisket, bay leaf, spices, salt and pepper. All natural, gluten free, no glue and no thickener, tied by hand.",
    per100g: { protein: 22, fat: 5 },
  },
  photo: { src: "/recipes/asset-sausages.webp", thumb: "/recipes/asset-sausages-thumb.webp",
    alt: "Asset sausages being laid out on the bench at Berto's Butchery" },
};
