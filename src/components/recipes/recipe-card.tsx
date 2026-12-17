"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronLeft, ChevronRight, ExternalLink, Lightbulb } from "lucide-react";
import { recipes } from "@/content/recipes";
import { recipeChips, recipeEyebrow } from "@/lib/domain/recipes";
import type { Macros, Recipe, RecipePhoto } from "@/types/recipe";
import { RecipeShare } from "./recipe-share";

const numbers = new Intl.NumberFormat("en-AU");

// A still from the episode, sized for phones (public/recipes, 960x540).
function Photo({ photo, className, hero = false }: { photo: RecipePhoto; className: string; hero?: boolean }) {
  // eslint-disable-next-line @next/next/no-img-element -- already sized and compressed at build time
  return <img className={className} src={photo.src} alt={photo.alt} width={960} height={540} loading={hero ? "eager" : "lazy"} decoding="async" />;
}

// Only the values a recipe has: a missing one is "not stated", never 0.
function MacroTiles({ macros }: { macros: Macros }) {
  const tiles = [["Calories", macros.kcal, "kcal"], ["Protein", macros.protein, "g"], ["Carbs", macros.carbs, "g"], ["Fat", macros.fat, "g"]] as const;
  return (
    <dl className="recipe-macros">
      {tiles.filter(([, value]) => value !== undefined).map(([label, value, unit]) => (
        <div key={label} className="recipe-tile"><dt>{label}</dt><dd>{`${numbers.format(value!)} ${unit}`}</dd></div>
      ))}
    </dl>
  );
}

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
  const { macros, partner, photo, secondPhoto } = recipe;
  const others = recipes.filter((other) => other.slug !== recipe.slug);

  return (
    <article className="recipe-page">
      <header className="recipe-header">
        <Link className="recipe-back" href="/"><ChevronLeft size={18} aria-hidden="true" />Home</Link>
        {photo && <Photo photo={photo} className="recipe-hero" hero />}
        <p className="recipe-eyebrow">{recipeEyebrow(recipe)}</p>
        <h1>{recipe.title}</h1>
        <p className="recipe-summary">{recipe.summary}</p>
        <ul className="recipe-chips" aria-label="At a glance">
          {recipeChips(recipe).map((chip) => <li key={chip}>{chip}</li>)}
        </ul>
      </header>

      {partner ? (
        <>
          <section className="recipe-block" aria-labelledby="recipe-contents-heading">
            <h2 id="recipe-contents-heading">What’s in them</h2>
            <p className="recipe-muted">{partner.contents}</p>
          </section>
          <section className="recipe-macros-section" aria-labelledby="recipe-macros-heading">
            <h2 id="recipe-macros-heading">Per 100 g</h2>
            <MacroTiles macros={partner.per100g} />
            <p className="recipe-macros-note">As stated by {partner.name}.</p>
          </section>
          {partner.offer && partner.offer.length > 0 && (
            <section className="recipe-block" aria-labelledby="recipe-offer-heading">
              <h2 id="recipe-offer-heading">Offer</h2>
              <ul className="recipe-offer">{partner.offer.map((line) => <li key={line}>{line}</li>)}</ul>
            </section>
          )}
        </>
      ) : (
      <>
      <section className="recipe-macros-section" aria-labelledby="recipe-macros-heading">
        <h2 id="recipe-macros-heading">Approx. macros per serve</h2>
        {macros ? (
          <>
            <MacroTiles macros={macros} />
            {recipe.macrosBasis && <p className="recipe-macros-note">Based on: {recipe.macrosBasis}</p>}
            <p className="recipe-macros-note">Estimates from standard food values; your brand and portions will change them.</p>
          </>
        ) : <p className="recipe-tile recipe-macros-soon">Macros coming soon</p>}
      </section>

      <section className="recipe-block" aria-labelledby="recipe-ingredients-heading">
        <h2 id="recipe-ingredients-heading">Ingredients</h2>
        {secondPhoto?.place === "ingredients" && <Photo photo={secondPhoto} className="recipe-photo" />}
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
        {secondPhoto?.place === "method" && <Photo photo={secondPhoto} className="recipe-photo" />}
      </section>

      </>
      )}

      {recipe.tips && recipe.tips.length > 0 && (
        <section className="recipe-tips" aria-labelledby="recipe-tips-heading">
          <h2 id="recipe-tips-heading"><Lightbulb size={18} aria-hidden="true" />Tips</h2>
          <ul>{recipe.tips.map((tip) => <li key={tip}>{tip}</li>)}</ul>
        </section>
      )}

      <a className="recipe-button recipe-watch" data-tone="quiet" href={recipe.sourceUrl} target="_blank" rel="noopener noreferrer">
        Watch the episode<ExternalLink size={18} aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
      </a>

      {!partner && <RecipeShare slug={recipe.slug} title={recipe.title} />}

      {others.length > 0 && (
        <nav className="recipe-block" aria-labelledby="recipe-more-heading">
          <h2 id="recipe-more-heading">More from {recipe.series}</h2>
          <ul className="recipe-more">
            {others.map((other) => (
              <li key={other.slug}>
                <Link href={`/recipes/${other.slug}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- a 160 px thumbnail, sized at build time */}
                  {other.photo ? <img className="recipe-more-thumb" src={other.photo.thumb} alt="" width={48} height={48} loading="lazy" decoding="async" /> : <span className="recipe-more-thumb" aria-hidden="true" />}
                  <span className="recipe-more-eyebrow">{recipeEyebrow(other)}</span>
                  <span className="recipe-more-title">{other.title}</span>
                  <ChevronRight size={18} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </article>
  );
}
