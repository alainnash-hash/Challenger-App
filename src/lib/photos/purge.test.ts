import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), remove: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("./storage", () => ({ removePhotoFiles: mocks.remove }));
import { drainPhotoQueue, drainPhotoQueueQuietly, runPhotoPurge } from "./purge";

// A fake server client: each rpc answers from a table of queued answers.
type Answer = { data: unknown; error: unknown };
const script = (answers: Record<string, Answer[] | Answer>) => {
  const used: Record<string, number> = {};
  mocks.rpc.mockImplementation(async (name: string) => {
    const entry = answers[name];
    if (!entry) return { data: null, error: null };
    if (!Array.isArray(entry)) return entry;
    const at = used[name] ?? 0;
    used[name] = at + 1;
    return entry[Math.min(at, entry.length - 1)];
  });
};
const paths = (...names: string[]) => names.map((path) => ({ path }));
const names = (...list: string[]) => list.map((name) => ({ name }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.remove.mockResolvedValue(true);
});

describe("draining the delete queue", () => {
  it("deletes what is queued, marks it done, and stops when the queue is empty", async () => {
    script({ photo_purge_pending: [{ data: paths("a/1.jpg", "a/1-t.jpg"), error: null }, { data: [], error: null }], photo_purge_mark: { data: 2, error: null } });
    expect(await drainPhotoQueue()).toEqual({ deleted: 2, failed: 0 });
    expect(mocks.remove).toHaveBeenCalledWith(["a/1.jpg", "a/1-t.jpg"]);
    expect(mocks.rpc).toHaveBeenCalledWith("photo_purge_mark", { p_paths: ["a/1.jpg", "a/1-t.jpg"], p_ok: true, p_error: undefined });
  });
  it("an empty queue deletes nothing", async () => {
    script({ photo_purge_pending: { data: [], error: null } });
    expect(await drainPhotoQueue()).toEqual({ deleted: 0, failed: 0 });
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it("a Storage failure marks the batch as an attempt and stops (it is offered again next time, up to 10 times)", async () => {
    mocks.remove.mockResolvedValue(false);
    script({ photo_purge_pending: { data: paths("a/1.jpg"), error: null }, photo_purge_mark: { data: 1, error: null } });
    expect(await drainPhotoQueue()).toEqual({ deleted: 0, failed: 1 });
    expect(mocks.rpc).toHaveBeenCalledWith("photo_purge_mark", { p_paths: ["a/1.jpg"], p_ok: false, p_error: "storage remove failed" });
    expect(mocks.rpc.mock.calls.filter(([name]) => name === "photo_purge_pending")).toHaveLength(1);
  });
  it("never loops forever: at most the given number of batches", async () => {
    script({ photo_purge_pending: { data: paths("a/1.jpg"), error: null }, photo_purge_mark: { data: 1, error: null } });
    expect(await drainPhotoQueue(3)).toEqual({ deleted: 3, failed: 0 });
    expect(mocks.rpc.mock.calls.filter(([name]) => name === "photo_purge_pending")).toHaveLength(3);
  });
  it("a database error is thrown by the drain, and swallowed by the quiet version used after a member's action", async () => {
    script({ photo_purge_pending: { data: null, error: new Error("db down") } });
    await expect(drainPhotoQueue()).rejects.toThrow("db down");
    await expect(drainPhotoQueueQuietly()).resolves.toBeUndefined();
  });
});

describe("the daily run", () => {
  it("deletes the photos of posts hidden for 7 days, drains the queue, then deletes orphan files", async () => {
    script({
      photo_purge_hidden: { data: 2, error: null },
      photo_purge_pending: [{ data: paths("a/1.jpg", "a/1-t.jpg", "b/2.jpg", "b/2-t.jpg"), error: null }, { data: [], error: null }],
      photo_purge_mark: { data: 4, error: null },
      photo_orphans: { data: names("c/old.jpg", "c/old-t.jpg"), error: null },
    });
    expect(await runPhotoPurge()).toEqual({ hiddenPurged: 2, deleted: 4, failed: 0, orphansDeleted: 2 });
    expect(mocks.rpc).toHaveBeenCalledWith("photo_purge_hidden", { p_days: 7 });
    expect(mocks.rpc).toHaveBeenCalledWith("photo_orphans", { p_grace_minutes: 60 });
    expect(mocks.remove).toHaveBeenCalledWith(["c/old.jpg", "c/old-t.jpg"]);
    // Order: the hidden purge first (it queues files), the queue next, orphans last.
    const order = mocks.rpc.mock.calls.map(([name]) => name);
    expect(order.indexOf("photo_purge_hidden")).toBeLessThan(order.indexOf("photo_purge_pending"));
    expect(order.indexOf("photo_purge_pending")).toBeLessThan(order.indexOf("photo_orphans"));
  });
  it("deletes orphans in batches of 100", async () => {
    script({ photo_purge_hidden: { data: 0, error: null }, photo_purge_pending: { data: [], error: null }, photo_orphans: { data: names(...Array.from({ length: 250 }, (_, i) => `o/${i}.jpg`)), error: null } });
    expect((await runPhotoPurge()).orphansDeleted).toBe(250);
    expect(mocks.remove.mock.calls.map(([batch]) => (batch as string[]).length)).toEqual([100, 100, 50]);
  });
  it("a batch that fails to delete is not counted", async () => {
    mocks.remove.mockResolvedValue(false);
    script({ photo_purge_hidden: { data: 0, error: null }, photo_purge_pending: { data: [], error: null }, photo_orphans: { data: names("o/1.jpg"), error: null } });
    expect((await runPhotoPurge()).orphansDeleted).toBe(0);
  });
  it("reports failed deletes so the cron answers 503, and throws when the database errors", async () => {
    mocks.remove.mockResolvedValue(false);
    script({ photo_purge_hidden: { data: 0, error: null }, photo_purge_pending: { data: paths("a/1.jpg"), error: null }, photo_purge_mark: { data: 1, error: null }, photo_orphans: { data: [], error: null } });
    expect((await runPhotoPurge()).failed).toBe(1);
    script({ photo_purge_hidden: { data: null, error: new Error("db down") } });
    await expect(runPhotoPurge()).rejects.toThrow("db down");
    script({ photo_purge_hidden: { data: 0, error: null }, photo_purge_pending: { data: [], error: null }, photo_orphans: { data: null, error: new Error("db down") } });
    await expect(runPhotoPurge()).rejects.toThrow("db down");
  });
});
