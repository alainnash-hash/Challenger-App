import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ env: vi.fn(), limit: vi.fn(), calls: [] as unknown[][], rows: [] as unknown[], error: null as unknown, users: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/env.server", () => ({ getServerEnv: mocks.env }));
vi.mock("@/lib/security/rate-limit", () => ({ clientAddress: () => "203.0.113.7", takeRateLimit: mocks.limit }));
// A fake query builder: records each call, answers with mocks.rows.
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => {
    const builder: Record<string, unknown> = {};
    for (const name of ["select", "order", "or", "limit"]) builder[name] = (...args: unknown[]) => { mocks.calls.push([name, ...args]); return builder; };
    builder.then = (done: (value: unknown) => unknown) => Promise.resolve({ data: mocks.rows, error: mocks.error }).then(done);
    return { from: (table: string) => { mocks.calls.push(["from", table]); return builder; }, auth: { admin: { listUsers: mocks.users } } };
  },
}));
import { GET } from "./export/route";
import { encodeCursor } from "@/lib/admin/export";

const key = "fixture-admin-key-not-real-0123456789abcdef";
const call = (query = "", auth = `Bearer ${key}`) => GET(new Request(`https://rewards.example.test/api/admin/export${query}`, { headers: { authorization: auth } }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.calls.length = 0; mocks.rows = []; mocks.error = null;
  mocks.env.mockReturnValue({ REWARDS_ADMIN_KEY: key });
  mocks.limit.mockResolvedValue("ok");
});

describe("the backup export route (read-only)", () => {
  it("refuses a wrong key", async () => {
    expect((await call("", "Bearer wrong-key-0123456789abcdef0123456789")).status).toBe(401);
  });
  it("lists the manifest: tables in restore order, keys and exact columns, plus auth users (id and email)", async () => {
    const body = await (await call()).json();
    expect(body.v).toBe(1);
    const names = body.tables.map((table: { name: string }) => table.name);
    expect(names.indexOf("members")).toBeLessThan(names.indexOf("points_ledger"));
    expect(names).toContain("auth.users");
    expect(names).not.toContain("security_events");
    expect(body.tables.find((table: { name: string }) => table.name === "auth.users").columns).toEqual(["id", "email"]);
  });
  it("pages a table by its key, stable order, with the next cursor when the page is full", async () => {
    mocks.rows = [{ member_id: "m1", local_date: "2026-12-01" }, { member_id: "m1", local_date: "2026-12-02" }];
    const body = await (await call(`?table=attendance_days&limit=2&cursor=${encodeCursor(["m0", "2026-11-30"])}`)).json();
    expect(mocks.calls).toContainEqual(["from", "attendance_days"]);
    expect(mocks.calls).toContainEqual(["or", 'member_id.gt."m0",and(member_id.eq."m0",local_date.gt."2026-11-30")']);
    expect(mocks.calls.filter((c) => c[0] === "order").map((c) => c[1])).toEqual(["member_id", "local_date"]);
    expect(mocks.calls).toContainEqual(["limit", 2]);
    expect(body.rows).toHaveLength(2);
    expect(body.nextCursor).toBe(encodeCursor(["m1", "2026-12-02"]));
    expect(typeof body.asOf).toBe("string");
  });
  it("ends with no cursor on a short page", async () => {
    mocks.rows = [{ id: "a" }];
    expect((await (await call("?table=members&limit=5")).json()).nextCursor).toBeNull();
  });
  it("reads auth users as id and email only, by page", async () => {
    mocks.users.mockResolvedValue({ data: { users: [{ id: "u1", email: "a@example.test", phone: "x", user_metadata: { secret: 1 } }] }, error: null });
    const body = await (await call(`?table=auth.users&limit=1&cursor=${encodeCursor([3])}`)).json();
    expect(mocks.users).toHaveBeenCalledWith({ page: 3, perPage: 1 });
    expect(body.rows).toEqual([{ id: "u1", email: "a@example.test" }]);
    expect(body.nextCursor).toBe(encodeCursor([4]));
  });
  it("answers 400 for an unknown or skipped table, a broken cursor or a bad limit", async () => {
    for (const [query, code] of [["?table=security_events", "invalid_table"], ["?table=nope", "invalid_table"], ["?table=members&cursor=zzz", "invalid_cursor"], ["?table=members&limit=5000", "invalid_limit"], ["?table=members&limit=0", "invalid_limit"]]) {
      const response = await call(query);
      expect(response.status, query).toBe(400);
      expect((await response.json()).code, query).toBe(code);
    }
  });
  it("answers 503 when the database read fails", async () => {
    mocks.error = { message: "down" };
    expect((await call("?table=members")).status).toBe(503);
  });
});
