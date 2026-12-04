import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ upload: vi.fn(), remove: vi.fn(), download: vi.fn(), from: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ storage: { from: mocks.from } }) }));
import { downloadPhotoFile, removePhotoFiles, uploadPhotoFiles } from "./storage";

// The server's Storage client is faked; this module is the only one that talks to the photo bucket.
const full = Buffer.from("full");
const thumb = Buffer.from("thumb");

beforeEach(() => {
  vi.resetAllMocks();
  mocks.from.mockReturnValue({ upload: mocks.upload, remove: mocks.remove, download: mocks.download });
  mocks.upload.mockResolvedValue({ error: null });
  mocks.remove.mockResolvedValue({ error: null });
});

describe("photo storage", () => {
  it("uploads both copies to the private bucket as JPEG, never replacing an existing file", async () => {
    expect(await uploadPhotoFiles("member-1", "photo-1", { full, thumb })).toBe(true);
    expect(mocks.from).toHaveBeenCalledWith("community-photos");
    expect(mocks.upload).toHaveBeenNthCalledWith(1, "member-1/photo-1.jpg", full, { contentType: "image/jpeg", upsert: false, cacheControl: "3600" });
    expect(mocks.upload).toHaveBeenNthCalledWith(2, "member-1/photo-1-t.jpg", thumb, { contentType: "image/jpeg", upsert: false, cacheControl: "3600" });
  });
  it("a failed first upload stops there; a failed second upload deletes the first so no half is left", async () => {
    mocks.upload.mockResolvedValueOnce({ error: new Error("down") });
    expect(await uploadPhotoFiles("member-1", "photo-1", { full, thumb })).toBe(false);
    expect(mocks.upload).toHaveBeenCalledTimes(1);
    expect(mocks.remove).not.toHaveBeenCalled();
    mocks.upload.mockReset();
    mocks.upload.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: new Error("down") });
    expect(await uploadPhotoFiles("member-1", "photo-1", { full, thumb })).toBe(false);
    expect(mocks.remove).toHaveBeenCalledWith(["member-1/photo-1.jpg"]);
  });
  it("downloads a file's bytes, or null when it is missing or Storage fails", async () => {
    const bytes = new Uint8Array([1, 2, 3]).buffer;
    mocks.download.mockResolvedValue({ data: { arrayBuffer: async () => bytes }, error: null });
    expect(await downloadPhotoFile("member-1/photo-1.jpg")).toBe(bytes);
    expect(mocks.download).toHaveBeenCalledWith("member-1/photo-1.jpg");
    mocks.download.mockResolvedValue({ data: null, error: new Error("not found") });
    expect(await downloadPhotoFile("member-1/photo-1.jpg")).toBeNull();
    mocks.download.mockResolvedValue({ data: null, error: null });
    expect(await downloadPhotoFile("x")).toBeNull();
  });
  it("removes files (nothing to remove is not an error, a Storage failure is reported)", async () => {
    expect(await removePhotoFiles([])).toBe(true);
    expect(mocks.remove).not.toHaveBeenCalled();
    expect(await removePhotoFiles(["a", "b"])).toBe(true);
    expect(mocks.remove).toHaveBeenCalledWith(["a", "b"]);
    mocks.remove.mockResolvedValue({ error: new Error("down") });
    expect(await removePhotoFiles(["a"])).toBe(false);
  });
});
