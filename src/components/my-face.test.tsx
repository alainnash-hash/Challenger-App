import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";

const loadMyProfile = vi.fn();
vi.mock("@/lib/profile/profile.server", () => ({ loadMyProfile: () => loadMyProfile() }));
const { MyFace } = await import("./my-face");

afterEach(cleanup);

describe("the face in the top bar", () => {
  it("shows the member's photo", async () => {
    loadMyProfile.mockResolvedValue({ name: "M", nickname: null, avatar: "/api/profile/photo/0b3c3c1e-8f0e-4a39-9a43-2b8f7c1d2e3f" });
    const { container } = render(await MyFace());
    expect(container.querySelector("img")?.getAttribute("src")).toBe("/api/profile/photo/0b3c3c1e-8f0e-4a39-9a43-2b8f7c1d2e3f");
  });
  it("keeps the plain icon with no photo or no profile", async () => {
    for (const profile of [{ name: "M", nickname: null, avatar: null }, null]) {
      loadMyProfile.mockResolvedValue(profile);
      const { container, unmount } = render(await MyFace());
      expect(container.querySelector("img")).toBeNull();
      expect(container.querySelector("svg")).toBeTruthy();
      unmount();
    }
  });
});
