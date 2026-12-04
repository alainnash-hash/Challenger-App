"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Check, Copy, Share2 } from "lucide-react";
import { recipeShareMessage, recipeShareOffer, recipeShareResult, type RecipeShareResult } from "@/lib/domain/recipes";

// "Made it? Share it and tag @assethp" (Nash, 4 Dec: "let us know you made the
// recipe by sharing online and tagging us"). Like the weekly story mission:
// post it anywhere, tag @assethp, then tap Done. Honour system; the points come
// from POST /api/recipes/share (once per recipe) and are shown as the route
// reports them. No image is made here: the phone's share sheet gets the text.
export function RecipeShare({ slug, title }: { slug: string; title: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RecipeShareResult | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function copy(text: string, said: string) {
    // A copy note replaces an old error, but never the "counted" answer.
    setResult((current) => (current?.kind === "claimed" || current?.kind === "already" ? current : null));
    try {
      await navigator.clipboard.writeText(text);
      setNote(said);
    } catch {
      // Blocked clipboard: the tag is short enough to type.
      setNote("Your phone wouldn’t copy it. Just type @assethp in your post.");
    }
  }

  async function share() {
    const text = `I made ${title} from @assethp’s FUEL THE ASSET.`;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ text });
        return;
      } catch (error) {
        // Closing the share sheet isn't a failure.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }
    await copy(text, "Copied. Paste it into your post.");
  }

  async function done() {
    if (busy) return;
    setBusy(true);
    let outcome: RecipeShareResult;
    try {
      const response = await fetch("/api/recipes/share", {
        method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ slug }),
      });
      outcome = recipeShareResult(response.status, await response.json().catch(() => null));
    } catch {
      // Offline or no answer: say so, change nothing.
      outcome = { kind: "unavailable" };
    }
    setBusy(false);
    setResult(outcome);
    if (outcome.kind === "claimed") router.refresh();
  }

  const message = result ? recipeShareMessage(result) : null;
  const counted = result?.kind === "claimed" || result?.kind === "already";

  return (
    <section className="recipe-share" aria-labelledby="recipe-share-heading">
      <div className="recipe-share-top">
        <h2 id="recipe-share-heading">Made it? Share it and tag @assethp</h2>
        <span className="recipe-points">+{recipeShareOffer}<span className="sr-only"> points</span></span>
      </div>
      <p className="recipe-muted">Post it on Instagram or anywhere you like and tag @assethp. Then tap Done for +{recipeShareOffer} points, once per recipe.</p>
      <div className="recipe-actions">
        <button type="button" className="recipe-button" data-tone="quiet" onClick={share}><Share2 size={18} aria-hidden="true" />Share</button>
        <button type="button" className="recipe-button" data-tone="quiet" onClick={() => copy("@assethp", "Copied @assethp")}><Copy size={18} aria-hidden="true" />Copy @assethp</button>
      </div>
      {!counted && (
        <button type="button" className="recipe-button recipe-done" onClick={done} disabled={busy} aria-busy={busy}>
          {busy ? "Adding…" : "Done, I tagged @assethp"}
        </button>
      )}
      {/* Always in the page, so screen readers hear it when its text changes. */}
      <p className="recipe-status" role="status" data-tone={message?.tone}>
        {message && <>{counted && <Check size={18} aria-hidden="true" />}{message.text}</>}
        {!message && note}
      </p>
      {result?.kind === "signed_out" && <Link className="recipe-link" href="/join">Sign in</Link>}
    </section>
  );
}
