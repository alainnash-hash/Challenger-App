import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { dubaiChocCreamOfRice as recipe } from "@/content/recipes/dubai-choc-cream-of-rice";
import { assetSausages } from "@/content/recipes/asset-sausages";
import { rizogalo } from "@/content/recipes/rizogalo";
import { HomeDashboard } from "@/components/home-dashboard";
import { RecipeCard } from "./recipe-card";
import { RecipeHomeCard } from "./recipe-home-card";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

const reply = (status: number, body: unknown) => vi.fn().mockResolvedValue({ status, json: async () => body });
const done = () => screen.getByRole("button", { name: "Done, I tagged @assethp" });

describe("the recipe page", () => {
  it("shows the title, all 7 ingredients and all 8 steps", () => {
    render(<RecipeCard recipe={recipe} />);
    expect(screen.getByRole("heading", { level: 1, name: "Dubai Choc Cream of Rice" })).toBeTruthy();
    expect(screen.getByText("FUEL THE ASSET · EP 3")).toBeTruthy();
    expect(screen.getByText("By Johnny")).toBeTruthy();
    expect(screen.getByText("~15 min")).toBeTruthy();
    expect(screen.getAllByRole("checkbox")).toHaveLength(7);
    expect(within(screen.getByRole("region", { name: "Method" })).getAllByRole("listitem")).toHaveLength(8);
    expect(screen.getByText("Rice flour (cream of rice)")).toBeTruthy();
    expect(screen.getByText("Finish with a drizzle of pistachio butter and a pinch of sea salt.")).toBeTruthy();
  });
  it("shows Macros coming soon when macros is null, and no invented numbers", () => {
    render(<RecipeCard recipe={{ ...recipe, macros: null }} />);
    expect(screen.getByText("Macros coming soon")).toBeTruthy();
    expect(screen.queryByText("Protein")).toBeNull();
  });
  it("shows the four macro tiles when the recipe has macros", () => {
    render(<RecipeCard recipe={{ ...recipe, macros: { kcal: 520, protein: 41, carbs: 78, fat: 6 } }} />);
    expect(screen.queryByText("Macros coming soon")).toBeNull();
    expect(screen.getByText("520 kcal")).toBeTruthy();
    expect(screen.getByText("41 g")).toBeTruthy();
    expect(screen.getByText("78 g")).toBeTruthy();
    expect(screen.getByText("6 g")).toBeTruthy();
  });
  it("marks only the optional ingredient", () => {
    render(<RecipeCard recipe={recipe} />);
    expect(screen.getAllByText("optional")).toHaveLength(1);
  });
  it("ticks ingredients off locally, and back on a second tap", () => {
    render(<RecipeCard recipe={recipe} />);
    const water = screen.getByRole("checkbox", { name: /^Water/ }) as HTMLInputElement;
    expect(water.checked).toBe(false);
    fireEvent.click(water);
    expect(water.checked).toBe(true);
    expect((screen.getByRole("checkbox", { name: /^Kataifi/ }) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(water);
    expect(water.checked).toBe(false);
  });
  it("lists the tips", () => {
    render(<RecipeCard recipe={recipe} />);
    expect(within(screen.getByRole("region", { name: "Tips" })).getAllByRole("listitem")).toHaveLength(2);
  });
  it("links to the episode in a new tab without leaking the opener", () => {
    render(<RecipeCard recipe={recipe} />);
    const link = screen.getByRole("link", { name: /Watch the episode/ });
    expect(link.getAttribute("href")).toBe("https://www.instagram.com/p/DgCWBaKhMeE/");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });
});

describe("share it and tag @assethp", () => {
  it("says up front that it is worth +10 points, once per recipe", () => {
    render(<RecipeCard recipe={recipe} />);
    expect(screen.getByText("Post it on Instagram or anywhere you like and tag @assethp. Then tap Done for +10 points, once per recipe.")).toBeTruthy();
    expect(document.querySelector(".recipe-points")?.textContent).toBe("+10 points");
  });
  it("copies @assethp to the clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    render(<RecipeCard recipe={recipe} />);
    fireEvent.click(screen.getByRole("button", { name: /Copy @assethp/ }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Copied @assethp"));
    expect(writeText).toHaveBeenCalledWith("@assethp");
  });
  it("opens the share sheet when the phone has one, and copies the text when it doesn't", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { share, clipboard: { writeText: vi.fn() } });
    render(<RecipeCard recipe={recipe} />);
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await waitFor(() => expect(share).toHaveBeenCalledOnce());
    expect(share.mock.calls[0]?.[0]?.text).toContain("@assethp");
    cleanup();

    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    render(<RecipeCard recipe={recipe} />);
    fireEvent.click(screen.getByRole("button", { name: "Share" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Copied. Paste it into your post."));
    expect(writeText.mock.calls[0]?.[0]).toContain("@assethp");
  });
  it("says +10 added when the route claims it, and removes the button", async () => {
    const fetchMock = reply(200, { result: "claimed", points: 10 });
    vi.stubGlobal("fetch", fetchMock);
    render(<RecipeCard recipe={recipe} />);
    fireEvent.click(done());
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("+10 added"));
    expect(fetchMock).toHaveBeenCalledWith("/api/recipes/share", expect.objectContaining({ method: "POST", body: JSON.stringify({ slug: "dubai-choc-cream-of-rice" }) }));
    expect(refresh).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: /Done, I tagged/ })).toBeNull();
  });
  it("says Already counted for this recipe, without refreshing", async () => {
    vi.stubGlobal("fetch", reply(200, { result: "already", points: 0 }));
    render(<RecipeCard recipe={recipe} />);
    fireEvent.click(done());
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Already counted for this recipe"));
    expect(refresh).not.toHaveBeenCalled();
  });
  it("shows a plain error, keeps the button, and never says points were added", async () => {
    vi.stubGlobal("fetch", reply(500, null));
    render(<RecipeCard recipe={recipe} />);
    fireEvent.click(done());
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("That didn’t go through. Please try again."));
    expect(done()).toBeTruthy();
    expect(screen.queryByText(/added/)).toBeNull();
  });
  it("shows the same error when the request itself fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    render(<RecipeCard recipe={recipe} />);
    fireEvent.click(done());
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("That didn’t go through. Please try again."));
  });
  it("sends signed-out members to sign in", async () => {
    vi.stubGlobal("fetch", reply(401, { error: "unauthorized" }));
    render(<RecipeCard recipe={recipe} />);
    fireEvent.click(done());
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Sign in to add your points."));
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/join");
  });
  it("disables the button while the request is out, so it can't be double-sent", async () => {
    let finish: (value: unknown) => void = () => {};
    const fetchMock = vi.fn().mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    vi.stubGlobal("fetch", fetchMock);
    render(<RecipeCard recipe={recipe} />);
    fireEvent.click(done());
    const busy = screen.getByRole("button", { name: "Adding…" }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    fireEvent.click(busy);
    finish({ status: 200, json: async () => ({ result: "claimed", points: 10 }) });
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("+10 added"));
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

describe("the FUEL THE ASSET card on Home", () => {
  it("shows the eyebrow, title, who made it and how long, and opens the recipe", () => {
    render(<RecipeHomeCard recipe={recipe} />);
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toBe("/recipes/dubai-choc-cream-of-rice");
    expect(link.textContent).toContain("FUEL THE ASSET · EP 3");
    expect(link.textContent).toContain("Dubai Choc Cream of Rice");
    expect(link.textContent).toContain("~15 min");
    expect(link.textContent).toContain("By Johnny");
    expect(link.textContent).not.toContain("Serves");
  });
  it("sits on the Home screen, whatever state it is in", () => {
    render(<HomeDashboard />);
    expect(screen.getByRole("link", { name: /FUEL THE ASSET · EP 4/ }).getAttribute("href")).toBe("/recipes/rizogalo");
  });
});

// The other three episodes (Nash, 17 Dec) and the website's macro estimates (Jimmy, 17 Dec).
describe("the FUEL THE ASSET set", () => {
  it("shows the episode photo first, then the second shot where it belongs", () => {
    const { container } = render(<RecipeCard recipe={recipe} />);
    const hero = screen.getByRole("img", { name: recipe.photo!.alt });
    expect(hero.getAttribute("src")).toBe("/recipes/dubai-choc-cream-of-rice.webp");
    expect(hero.getAttribute("loading")).toBe("eager");
    const drizzle = screen.getByRole("img", { name: recipe.secondPhoto!.alt });
    expect(drizzle.getAttribute("loading")).toBe("lazy");
    // The drizzle shot follows the last step of the method.
    const steps = container.querySelector("ol")!;
    expect(steps.compareDocumentPosition(drizzle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows the sausage photo on the partner page, with no second shot", () => {
    render(<RecipeCard recipe={assetSausages} />);
    expect(screen.getAllByRole("img").filter((i) => i.getAttribute("alt"))).toHaveLength(1);
  });

  it("puts a small photo on the Home card, hidden from screen readers", () => {
    const { container } = render(<RecipeHomeCard recipe={rizogalo} />);
    const thumb = container.querySelector("img.fuel-thumb")!;
    expect(thumb.getAttribute("src")).toBe("/recipes/rizogalo-thumb.webp");
    expect(thumb.getAttribute("alt")).toBe("");
  });

  it("labels the macros as approximate per serve, with what they assume", () => {
    render(<RecipeCard recipe={recipe} />);
    const macros = screen.getByRole("region", { name: "Approx. macros per serve" });
    expect(within(macros).getByText("500 kcal")).toBeTruthy();
    expect(within(macros).getByText("32 g")).toBeTruthy();
    expect(within(macros).getByText(/^Based on: 85 g rice flour, 35 g whey/)).toBeTruthy();
    expect(within(macros).getByText("Estimates from standard food values; your brand and portions will change them.")).toBeTruthy();
  });
  it("shows Rizogalo as meal prep for 10 with 30 g protein a serve and nothing left to confirm", () => {
    render(<RecipeCard recipe={rizogalo} />);
    expect(screen.getByText("Serves 10")).toBeTruthy();
    expect(within(screen.getByRole("region", { name: "Approx. macros per serve" })).getByText("30 g")).toBeTruthy();
    expect(screen.queryByText(/to be confirmed/i)).toBeNull();
  });
  it("shows the sausages as a partner product: what's in them and per 100 g, no method, no points, and the offer", () => {
    render(<RecipeCard recipe={assetSausages} />);
    expect(screen.getByRole("heading", { name: "What’s in them" })).toBeTruthy();
    const per100 = screen.getByRole("region", { name: "Per 100 g" });
    expect(within(per100).getByText("22 g")).toBeTruthy();
    expect(within(per100).getByText("5 g")).toBeTruthy();
    expect(within(per100).queryByText("Calories")).toBeNull();
    expect(screen.queryByRole("region", { name: "Method" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Ingredients" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Done, I tagged @assethp" })).toBeNull();
    const offer = screen.getByRole("region", { name: "Offer" });
    expect(within(offer).getAllByRole("listitem")).toHaveLength(2);
    expect(within(offer).getByText(/claim a free week/)).toBeTruthy();
    expect(within(offer).getByText(/for \$15 off/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Watch the episode/ }).getAttribute("href")).toBe("https://www.instagram.com/p/De_U1KABnaH/");
  });
  it("links to the other three episodes from each recipe", () => {
    render(<RecipeCard recipe={recipe} />);
    const more = screen.getByRole("navigation", { name: "More from FUEL THE ASSET" });
    expect(within(more).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/recipes/baklava-cream-of-rice", "/recipes/asset-sausages", "/recipes/rizogalo",
    ]);
  });
});
