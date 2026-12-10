// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("server-only", () => ({}));
const downscale = vi.fn();
vi.mock("@/lib/photos/downscale", async (importOriginal) => ({ ...(await importOriginal<typeof import("@/lib/photos/downscale")>()), downscalePhoto: (file: Blob) => downscale(file) }));

import { CommunityFeed } from "./community-feed";
import { feedToCommunity } from "@/lib/member/community.server";
import { actionEvent } from "./action-form";
import { PhotoPrepareError } from "@/lib/photos/downscale";
import { communitySchema } from "@/lib/domain/community";

const now = Date.parse("2026-12-04T04:00:00Z");
const PHOTO = "6f1c2f6e-4e57-4c43-a3b5-0d2a3f9b7a10";
const row = (over: Record<string, unknown> = {}) => ({
  id: "p1", name: "Sam", initial: "S", posted_at: "2026-12-04T03:00:00Z", body: "Sunday long run", mission_title: null,
  high_fives: 2, mine: true, high_fived: false, reply_count: 0, replies: [], photo_id: PHOTO, photo_alt: "Sunrise over the river path", photo_state: "live", ...over,
});

let fetchMock: ReturnType<typeof vi.fn>;
const events: string[] = [];
const onAction = (event: Event) => events.push((event as CustomEvent<{ outcome: string }>).detail.outcome);

beforeEach(() => {
  refresh.mockReset(); downscale.mockReset(); events.length = 0;
  fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
  URL.createObjectURL = vi.fn(() => "blob:preview"); URL.revokeObjectURL = vi.fn();
  window.addEventListener(actionEvent, onAction);
});
afterEach(() => { cleanup(); window.removeEventListener(actionEvent, onAction); vi.unstubAllGlobals(); });

const reply = (status: number, body: unknown) => Promise.resolve({ ok: status >= 200 && status < 300, status, json: async () => body } as Response);
const composer = () => render(<CommunityFeed data={feedToCommunity([])} now={now} canPost />);
async function pickPhoto() {
  downscale.mockResolvedValue(new Blob([new Uint8Array(500_000)], { type: "image/jpeg" }));
  const input = screen.getByTestId("community-photo-input") as HTMLInputElement;
  await act(async () => { fireEvent.change(input, { target: { files: [new File([new Uint8Array(10)], "IMG_1.jpg", { type: "image/jpeg" })] } }); });
  await screen.findByRole("img", { name: "Preview of your photo" });
}
const write = (text: string) => fireEvent.change(screen.getByRole("textbox", { name: /Share something|Say something/ }), { target: { value: text } });

describe("adding a photo to a post", () => {
  it("opens the photo picker with JPEG, PNG and WebP only, so iPhones convert HEIC", () => {
    composer();
    const input = screen.getByTestId("community-photo-input") as HTMLInputElement;
    expect(input.accept).toBe("image/jpeg,image/png,image/webp");
    expect((screen.getByRole("button", { name: "Add a photo" }) as HTMLButtonElement).disabled).toBe(false);
  });

  it("shows the preview with the privacy notice and the unticked consent box", async () => {
    composer();
    await pickPhoto();
    expect(screen.getByText("Before you post")).toBeTruthy();
    expect(screen.getByText(/Photos are seen by every member of the AHP community/)).toBeTruthy();
    expect(screen.getByText(/We remove the location and camera details/)).toBeTruthy();
    expect((screen.getByRole("checkbox", { name: "Everyone in this photo is OK with it being shared." }) as HTMLInputElement).checked).toBe(false);
    expect(screen.getByRole("button", { name: "Post photo" })).toBeTruthy();
  });

  it("requires the consent tick: posting without it shows the message and sends nothing", async () => {
    composer();
    await pickPhoto();
    write("Sunday long run");
    fireEvent.click(screen.getByRole("button", { name: "Post photo" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Tick the box to share this photo.");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("checkbox").getAttribute("aria-invalid")).toBe("true");
  });

  it("sends the shrunk photo, the words and consent=1 to /api/community/photo, then clears and refreshes", async () => {
    fetchMock.mockImplementation(() => reply(200, { result: "posted", id: "p9", photo: { id: PHOTO, src: `/api/community/photo/${PHOTO}`, alt: "x", state: "live" } }));
    composer();
    await pickPhoto();
    write("Sunday long run");
    fireEvent.change(screen.getByLabelText("Describe the photo (optional)"), { target: { value: "River path at sunrise" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Post photo" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/community/photo");
    expect(init.method).toBe("POST");
    const body = init.body as FormData;
    expect(body.get("consent")).toBe("1");
    expect(body.get("body")).toBe("Sunday long run");
    expect(body.get("alt")).toBe("River path at sunrise");
    const sent = body.get("photo") as File;
    expect(sent.type).toBe("image/jpeg");
    expect(sent.size).toBe(500_000);
    expect(sent.size).toBeLessThan(4 * 1024 * 1024);
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(events).toEqual(["posted"]);
    expect(screen.queryByRole("img", { name: "Preview of your photo" })).toBeNull();
    expect((screen.getByRole("textbox", { name: "Share something with the gym" }) as HTMLTextAreaElement).value).toBe("");
  });

  it("never sends the consent field unless the box is ticked", async () => {
    fetchMock.mockImplementation(() => reply(400, { error: "consent_required" }));
    composer();
    await pickPhoto();
    write("Hello");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Post photo" }));
    await screen.findByRole("alert");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says the photo is waiting for staff when the server holds it", async () => {
    fetchMock.mockImplementation(() => reply(200, { result: "posted", id: "p9", photo: { id: PHOTO, src: "/x", alt: "x", state: "held" } }));
    composer();
    await pickPhoto();
    write("Hello");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Post photo" }));
    await waitFor(() => expect(events).toEqual(["photo_held"]));
  });

  it.each([
    [400, { error: "unsupported_type", reason: "heic" }, "Please choose a JPEG or PNG."],
    [413, { error: "too_large" }, "That photo is too big. Try a smaller one."],
    [429, { error: "limited" }, "Slow down, try again in a few minutes."],
    [409, { error: "photo_limit" }, "You’ve reached the photo limit. Remove an older photo to add a new one."],
    [400, { error: "corrupt" }, "We couldn’t read that photo."],
    [503, { error: "unavailable" }, "That didn’t go through. Please try again."],
  ])("shows a plain sentence for %i %j and keeps the member's photo and words", async (status, answer, text) => {
    fetchMock.mockImplementation(() => reply(status, answer));
    composer();
    await pickPhoto();
    write("Keep my words");
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Post photo" }));
    expect((await screen.findByRole("alert")).textContent).toBe(text);
    expect(screen.getByRole("img", { name: "Preview of your photo" })).toBeTruthy();
    expect((screen.getByRole("textbox", { name: "Say something about your photo" }) as HTMLTextAreaElement).value).toBe("Keep my words");
    expect(refresh).not.toHaveBeenCalled();
  });

  it("explains a photo the browser can't prepare, and shows no preview", async () => {
    downscale.mockRejectedValue(new PhotoPrepareError("heic"));
    composer();
    const input = screen.getByTestId("community-photo-input") as HTMLInputElement;
    await act(async () => { fireEvent.change(input, { target: { files: [new File([new Uint8Array(10)], "IMG_2.HEIC", { type: "image/heic" })] } }); });
    expect((await screen.findByRole("alert")).textContent).toBe("Please choose a JPEG or PNG.");
    expect(screen.queryByRole("img", { name: "Preview of your photo" })).toBeNull();
  });

  it("lets the member take the photo out again", async () => {
    composer();
    await pickPhoto();
    fireEvent.click(screen.getByRole("button", { name: "Take this photo out of your post" }));
    expect(screen.queryByText("Before you post")).toBeNull();
    expect(screen.getByRole("button", { name: "Post" })).toBeTruthy();
  });

  it("still posts words only to /api/community/post", async () => {
    fetchMock.mockImplementation(() => reply(200, { outcome: "posted" }));
    composer();
    write("Just words");
    fireEvent.click(screen.getByRole("button", { name: "Post" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(fetchMock.mock.calls[0]![0]).toBe("/api/community/post");
    await waitFor(() => expect(events).toEqual(["posted"]));
  });
});

describe("a photo in the feed", () => {
  it("shows a live photo through our own route, with its description", () => {
    render(<CommunityFeed data={feedToCommunity([row({ mine: false })])} now={now} canPost />);
    const photo = screen.getByRole("img", { name: "Sunrise over the river path" });
    expect(decodeURIComponent(photo.getAttribute("src") ?? "")).toContain(`/api/community/photo/${PHOTO}`);
    expect(screen.queryByText("Waiting for staff")).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove photo" })).toBeNull();
  });

  it("shows the poster their own held photo as 'Waiting for staff', and nobody else", () => {
    const held = row({ photo_state: "held" });
    render(<CommunityFeed data={feedToCommunity([held])} now={now} canPost />);
    expect(screen.getByText("Waiting for staff")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Sunrise over the river path" })).toBeTruthy();
    cleanup();
    const others = feedToCommunity([row({ photo_state: "held", mine: false })]);
    expect(others.posts[0]!.photo).toBeUndefined();
    render(<CommunityFeed data={others} now={now} canPost />);
    expect(screen.queryByRole("img", { name: "Sunrise over the river path" })).toBeNull();
    expect(screen.getByText("Sunday long run")).toBeTruthy();
  });

  it("only offers Remove photo on your own post, with a second tap to confirm", async () => {
    fetchMock.mockImplementation(() => reply(200, { result: "removed" }));
    render(<CommunityFeed data={feedToCommunity([row()])} now={now} canPost />);
    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
    expect(screen.getByRole("group", { name: "Remove this photo?" })).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(screen.getByRole("button", { name: "Remove photo" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, remove" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(fetchMock.mock.calls[0]![0]).toBe(`/api/community/photo/${PHOTO}`);
    expect((fetchMock.mock.calls[0]![1] as RequestInit).method).toBe("DELETE");
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(events).toEqual(["photo_removed"]);
  });

  it("tells the member when removing didn't work", async () => {
    fetchMock.mockImplementation(() => reply(503, { error: "unavailable" }));
    render(<CommunityFeed data={feedToCommunity([row()])} now={now} canPost />);
    fireEvent.click(screen.getByRole("button", { name: "Remove photo" }));
    fireEvent.click(screen.getByRole("button", { name: "Yes, remove" }));
    await waitFor(() => expect(events).toEqual(["unavailable"]));
  });

  it("maps the feed's photo columns: the id, the route, the alt text and the state", () => {
    const [post] = feedToCommunity([row(), row({ id: "p2", photo_id: null })]).posts;
    expect(post!.photo).toEqual({ id: PHOTO, src: `/api/community/photo/${PHOTO}`, alt: "Sunrise over the river path", state: "live" });
    expect(feedToCommunity([row({ id: "p2", photo_id: null })]).posts[0]!.photo).toBeUndefined();
    expect(feedToCommunity([row({ photo_alt: " " })]).posts[0]!.photo!.alt).toBe("Photo shared by a member");
  });
});

// Profile photos beside names (Nash, 7 Dec): the feed's avatar ids become the app's own address; a face shows them.
describe("profile photos in the feed", () => {
  const FACE = "7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d";
  it("maps the author's and each replier's photo, and leaves off anything that isn't an id", () => {
    const replies = [{ id: "r1", name: "Lee", initial: "L", posted_at: "2026-12-04T03:30:00Z", body: "Nice", mine: false, avatar: FACE },
      { id: "r2", name: "Kim", initial: "K", posted_at: "2026-12-04T03:31:00Z", body: "Go", mine: false, avatar: "../../etc" }];
    const post = feedToCommunity([row({ avatar: FACE, replies, reply_count: 2 })]).posts[0]!;
    expect(post.author.avatar).toBe(`/api/profile/photo/${FACE}`);
    expect(post.replies.map((r) => r.avatar)).toEqual([`/api/profile/photo/${FACE}`, undefined]);
    expect(feedToCommunity([row()]).posts[0]!.author.avatar).toBeUndefined();
  });
  it("shows the photo in place of the initial", () => {
    const { container } = render(<CommunityFeed data={feedToCommunity([row({ avatar: FACE, mine: false })])} now={now} canPost />);
    const face = container.querySelector(".community-posts .community-avatar img");
    expect(face?.getAttribute("src")).toBe(`/api/profile/photo/${FACE}`);
    expect(face?.getAttribute("alt")).toBe("");
  });
  it("takes only the app's photo address or the drawn sample face, never another address", () => {
    const withFace = (avatar: string) => communitySchema.safeParse({ posts: [{ id: "p", author: { name: "Sam", initials: "S", avatar }, postedAt: "2026-12-04T03:30:00Z", kind: "post", text: "Hi", highFives: 0 }] }).success;
    expect(withFace(`/api/profile/photo/${FACE}`)).toBe(true);
    expect(withFace("/sample/face.svg")).toBe(true);
    for (const bad of ["https://example.test/a.jpg", "/sample/member-photo.jpg", "/sample/../api/x.svg", "/api/profile/photo/x"]) expect(withFace(bad)).toBe(false);
  });
});

// Nash, 8 Dec: "just add coach". Anyone who doesn't compete shows a small "Coach" label after their name. Nash, 10 Dec: every non-competing account is staff (the STAFF ACCESS plan includes reception), so it reads "Staff".
describe("the Coach label", () => {
  it("maps the feed's coach flag for the author and each reply, and shows the label after the name", () => {
    const replies = [{ id: "r1", name: "Lee", initial: "L", posted_at: "2026-12-04T03:30:00Z", body: "Nice", mine: false, coach: true },
      { id: "r2", name: "Kim", initial: "K", posted_at: "2026-12-04T03:31:00Z", body: "Go", mine: false }];
    const data = feedToCommunity([row({ coach: true, replies, reply_count: 2, mine: false })]);
    const post = data.posts[0]!;
    expect(post.author.coach).toBe(true);
    expect(post.replies.map((r) => r.coach)).toEqual([true, undefined]);
    expect(feedToCommunity([row()]).posts[0]!.author.coach).toBeUndefined();
    const { container } = render(<CommunityFeed data={data} now={now} canPost />);
    expect([...container.querySelectorAll(".community-coach")].map((el) => el.textContent)).toEqual(["Staff", "Staff"]);
  });
});
