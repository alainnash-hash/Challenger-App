"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronLeft, ExternalLink, Lightbulb } from "lucide-react";
import { recipeChips, recipeEyebrow } from "@/lib/domain/recipes";
import type { Recipe } from "@/types/recipe";
import { RecipeShare } from "./recipe-share";

const numbers = new Intl.NumberFormat("en-AU");

// The whole recipe page, in the app's look (Nash, 4 Dec: match the Survivor teal
// style, not black and lime). Client because of the ingredient checklist: ticks
// are local to this visit.
export function RecipeCard({ recipe }: { recipe: Recipe }) {
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  const toggle = (index: number) => setTicked((current) => {
    const next = new Set(current);
    if (!next.delete(index)) next.add(index);
    return next;
  });
  const { macros } = recipe;

  return (
    <article className="recipe-page">
      <header className="recipe-header">
        <Link className="recipe-back" href="/"><ChevronLeft size={18} aria-hidden="true" />Home</Link>
        <p className="recipe-eyebrow">{recipeEyebrow(recipe)}</p>
        <h1>{recipe.title}</h1>
        <p className="recipe-summary">{recipe.summary}</p>
        <ul className="recipe-chips" aria-label="At a glance">
          {recipeChips(recipe).map((chip) => <li key={chip}>{chip}</li>)}
        </ul>
      </header>

      <section aria-label="Macros">
        {macros ? (
          <dl className="recipe-macros">
            {[["Calories", `${numbers.format(macros.kcal)} kcal`], ["Protein", `${numbers.format(macros.protein)} g`],
              ["Carbs", `${numbers.format(macros.carbs)} g`], ["Fat", `${numbers.format(macros.fat)} g`]].map(([label, value]) => (
              <div key={label} className="recipe-tile"><dt>{label}</dt><dd>{value}</dd></div>
            ))}
          </dl>
        ) : <p className="recipe-tile recipe-macros-soon">Macros coming soon</p>}
      </section>

      <section className="recipe-block" aria-labelledby="recipe-ingredients-heading">
        <h2 id="recipe-ingredients-heading">Ingredients</h2>
        <ul className="recipe-ingredients">
          {recipe.ingredients.map((ingredient, index) => (
            <li key={ingredient.item}>
              <label data-ticked={ticked.has(index) || undefined}>
                <input type="checkbox" checked={ticked.has(index)} onChange={() => toggle(index)} />
                <span className="recipe-ingredient-text">
                  <span className="recipe-ingredient-item">{ingredient.item}</span>{" "}
                  {ingredient.amount && <span className="recipe-ingredient-amount">{ingredient.amount}</span>}
                  {ingredient.note && <>{" "}<span className="recipe-ingredient-note">{ingredient.note}</span></>}
                  {ingredient.optional && <>{" "}<span className="recipe-pill">optional</span></>}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </section>

      <section className="recipe-block" aria-labelledby="recipe-method-heading">
        <h2 id="recipe-method-heading">Method</h2>
        <ol className="recipe-steps" role="list">
          {recipe.steps.map((step, index) => (
            <li key={step}>
              <span className="recipe-step-number" aria-hidden="true">{index + 1}</span>
              <p>{step}</p>
            </li>
          ))}
        </ol>
      </section>

      {recipe.tips && recipe.tips.length > 0 && (
        <section className="recipe-tips" aria-labelledby="recipe-tips-heading">
          <h2 id="recipe-tips-heading"><Lightbulb size={18} aria-hidden="true" />Tips</h2>
          <ul>{recipe.tips.map((tip) => <li key={tip}>{tip}</li>)}</ul>
        </section>
      )}

      <a className="recipe-button recipe-watch" data-tone="quiet" href={recipe.sourceUrl} target="_blank" rel="noopener noreferrer">
        Watch the episode<ExternalLink size={18} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
      </a>

      <RecipeShare slug={recipe.slug} title={recipe.title} />
    </article>
  );
}
