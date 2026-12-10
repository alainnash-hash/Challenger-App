// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { migratedDb } from "../../../scripts/pglite-db.mjs";
import { afterKey, decodeCursor, encodeCursor, exportSkipped, exportTables, selectList } from "./export";

// Columns deliberately never exported.
const omitted: Record<string, string[]> = { members: ["claim_token"] };

let actual: Map<string, { columns: string[]; pk: string[] }>;
let db: Awaited<ReturnType<typeof migratedDb>>["db"];
beforeAll(async () => {
  ({ db } = await migratedDb());
  const cols = await db.query<{ t: string; c: string }>(`select table_name t, column_name c from information_schema.columns
    where table_schema = 'public' and table_name in (select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE')`);
  const pks = await db.query<{ t: string; pk: string }>(`select c.relname t, string_agg(a.attname, ',' order by array_position(i.indkey, a.attnum)) pk
    from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attnum = any(i.indkey) where i.indisprimary and n.nspname = 'public' group by c.relname`);
  actual = new Map();
  for (const { t, c } of cols.rows) actual.set(t, { columns: [...(actual.get(t)?.columns ?? []), c], pk: [] });
  for (const { t, pk } of pks.rows) actual.get(t)!.pk = pk.split(",");
}, 120_000);

describe("the backup export catalogue", () => {
  it("has decided on every table: exported or deliberately skipped", () => {
    const decided = new Set([...exportTables.map((table) => table.name), ...exportSkipped]);
    expect([...actual.keys()].filter((name) => !decided.has(name)).sort()).toEqual([]);
    expect([...decided].filter((name) => !actual.has(name))).toEqual([]);
  });
  it("lists every column exactly (a new column fails here until it is decided), with the real primary key", () => {
    for (const table of exportTables) {
      const real = actual.get(table.name)!;
      expect([...table.columns].sort(), table.name).toEqual(real.columns.filter((column) => !omitted[table.name]?.includes(column)).sort());
      expect(table.pk, table.name).toEqual(real.pk);
    }
  });
  // Jimmy, 10 Dec: the first nightly backup failed because the server key couldn't read 6 tables (5 revoked, and
  // workouts.note never granted). The route runs exactly this query as service_role, so every table must answer it.
  it("the server key can read every exported column of every table, with the route's own select", async () => {
    const refused: string[] = [];
    for (const table of exportTables) {
      const columns = selectList(table).split(",").map((item) => item.includes(":") ? item.split(":").slice(1).join(":") : item);
      await db.exec("set role service_role;");
      try { await db.query(`select ${columns.join(", ")} from public.${table.name} order by ${table.pk.join(", ")} limit 1`); }
      catch (error) { refused.push(`${table.name}: ${error instanceof Error ? error.message : String(error)}`); }
      finally { await db.exec("reset role;"); }
    }
    expect(refused).toEqual([]);
  });
  it("never exports the linking secret", () => {
    expect(exportTables.find((table) => table.name === "members")!.columns).not.toContain("claim_token");
  });
});

describe("paging helpers", () => {
  it("round-trips a cursor and refuses a broken one", () => {
    expect(decodeCursor(encodeCursor(["a", 2]), 2)).toEqual(["a", "2"]);
    expect(decodeCursor(encodeCursor(["a"]), 2)).toBeNull();
    expect(decodeCursor("not json!", 1)).toBeNull();
  });
  it("builds 'after this key' for one and several key columns, quoting awkward values", () => {
    expect(afterKey(["id"], ["7"])).toBe('id.gt."7"');
    expect(afterKey(["a", "b"], ["x,y", 'q"z'])).toBe('a.gt."x,y",and(a.eq."x,y",b.gt."q\\"z")');
  });
  it("sends bigint and numeric columns as text", () => {
    expect(selectList(exportTables.find((table) => table.name === "attendance_days")!)).toContain("seq:seq::text");
  });
});
