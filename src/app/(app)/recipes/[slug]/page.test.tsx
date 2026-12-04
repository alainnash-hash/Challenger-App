import { beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.fn();
vi.mock("@/lib/auth/session", () => ({ getAccountSession: () => session() }));
vi.mock("@/components/recipes/recipe-card", () => ({ RecipeCard: () => null }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); },
  notFound: () => { throw new Error("NOT_FOUND"); },
}));

import RecipePage, { generateMetadata } from "./page";

const open = (slug: string) => RecipePage({ params: Promise.resolve({ slug }) });

describe("the recipe page is members only", () => {
  beforeEach(() => session.mockReset());

  it("sends a signed-out visitor to sign in", async () => {
    session.mockResolvedValue({ status: "signed_out" });
    await expect(open("dubai-choc-cream-of-rice")).rejects.toThrow("REDIRECT /join");
  });
  it("shows the recipe to a signed-in member", async () => {
    session.mockResolvedValue({ status: "signed_in", email: null });
    const page = await open("dubai-choc-cream-of-rice");
    expect((page as { props: { recipe: { slug: string } } }).props.recipe.slug).toBe("dubai-choc-cream-of-rice");
  });
  it("keeps the recipe name out of the page head for a signed-out visitor", async () => {
    session.mockResolvedValue({ status: "signed_out" });
    expect(await generateMetadata({ params: Promise.resolve({ slug: "dubai-choc-cream-of-rice" }) })).toEqual({});
    session.mockResolvedValue({ status: "signed_in", email: null });
    expect((await generateMetadata({ params: Promise.resolve({ slug: "dubai-choc-cream-of-rice" }) })).title).toBe("Dubai Choc Cream of Rice");
  });
  it("is a 404 for a recipe that doesn't exist, once signed in", async () => {
    session.mockResolvedValue({ status: "signed_in", email: null });
    await expect(open("nothing")).rejects.toThrow("NOT_FOUND");
  });
});
