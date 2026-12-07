import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const mocks = vi.hoisted(() => ({ refresh: vi.fn(), downscale: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
vi.mock("@/lib/photos/downscale", async (original) => ({ ...(await original<object>()), downscalePhoto: mocks.downscale }));
import { Face } from "../face";
import { ProfileHeader, nameProblemText } from "./profile-header";

// The top of You (Nash, 7 Dec: photo and name first): your face and the name others see, and "Edit profile".
// Synthetic names and ids only.
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.resetAllMocks(); });
const PHOTO = "/api/profile/photo/7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d";
const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("Face", () => {
  it("shows the photo when there is one, with an empty alt (the name is next to it)", () => {
    const { container } = render(<Face initial="S" src={PHOTO} className="community-avatar" />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe(PHOTO);
    expect(img.getAttribute("alt")).toBe("");
    expect(container.textContent).toBe("");
  });
  it("shows the initial without one", () => {
    const { container } = render(<Face initial="S" className="community-avatar" />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toBe("S");
  });
});

describe("the top of You", () => {
  it("shows the name others see and your initial, and Edit profile opens the sheet", () => {
    render(<ProfileHeader profile={{ name: "Sam", nickname: null, avatar: null }} />);
    expect(screen.getByRole("heading", { level: 1, name: "You, Sam" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    expect(screen.getByRole("dialog", { name: "Edit profile" })).toBeTruthy();
    expect((screen.getByLabelText("Display name") as HTMLInputElement).value).toBe("");
    expect(screen.getByRole("button", { name: "Add a photo" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove photo" })).toBeNull();
  });
  it("saves a name and shows what now shows", async () => {
    const fetch = vi.fn().mockResolvedValue(answer({ result: "saved", name: "Big Sam" }));
    vi.stubGlobal("fetch", fetch);
    render(<ProfileHeader profile={{ name: "Sam", nickname: null, avatar: null }} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: " Big Sam " } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    await screen.findByText("Saved. Others now see Big Sam.");
    expect(fetch).toHaveBeenCalledWith("/api/profile/name", expect.objectContaining({ method: "POST", body: JSON.stringify({ name: " Big Sam " }) }));
    expect(mocks.refresh).toHaveBeenCalled();
  });
  it.each([
    ["blocked", "Please choose a different name."],
    ["too_long", "Keep it to 24 characters or fewer."],
    ["too_short", "Use at least 2 characters."],
    ["no_letters", "Use at least one letter or number."],
  ])("explains a refused name (%s) in plain words", async (reason, text) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(answer({ error: "invalid", reason }, 400)));
    render(<ProfileHeader profile={{ name: "Sam", nickname: null, avatar: null }} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    fireEvent.change(screen.getByLabelText("Display name"), { target: { value: "Whatever" } });
    fireEvent.click(screen.getByRole("button", { name: "Save name" }));
    expect((await screen.findByRole("alert")).textContent).toBe(text);
    expect(nameProblemText(reason)).toBe(text);
  });
  it("with a photo: shows it, and Remove photo takes it off", async () => {
    const fetch = vi.fn().mockResolvedValue(answer({ result: "removed" }));
    vi.stubGlobal("fetch", fetch);
    const { container } = render(<ProfileHeader profile={{ name: "Sam", nickname: "Sam", avatar: PHOTO }} />);
    expect(container.querySelector(".you-face img")?.getAttribute("src")).toBe(PHOTO);
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
    await waitFor(() => expect(fetch).toHaveBeenCalledWith("/api/profile/photo", expect.objectContaining({ method: "DELETE" })));
    await screen.findByText("Photo removed.");
    expect(mocks.refresh).toHaveBeenCalled();
  });
  it("a chosen photo is shrunk on the phone, then uploaded", async () => {
    mocks.downscale.mockResolvedValue(new Blob(["x"], { type: "image/jpeg" }));
    const fetch = vi.fn().mockResolvedValue(answer({ result: "saved", src: PHOTO }));
    vi.stubGlobal("fetch", fetch);
    render(<ProfileHeader profile={{ name: "Sam", nickname: null, avatar: null }} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit profile" }));
    const picker = screen.getByLabelText("Choose a photo") as HTMLInputElement;
    fireEvent.change(picker, { target: { files: [new File(["x"], "me.jpg", { type: "image/jpeg" })] } });
    await screen.findByText("Photo saved.");
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/profile/photo");
    expect((init.body as FormData).get("photo")).toBeInstanceOf(Blob);
  });
});
