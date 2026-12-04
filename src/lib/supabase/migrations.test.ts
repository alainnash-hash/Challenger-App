import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { tables as checkedTables } from "../../../scripts/check-rls.mjs";

// Text-level checks on the migration files. They catch omissions at review time;
// they do not prove what the hosted database actually enforces.
const dir = path.resolve(process.cwd(), "supabase/migrations");
const sql = readdirSync(dir).filter((file) => file.endsWith(".sql")).sort()
  .map((file) => readFileSync(path.join(dir, file), "utf8")).join("\n")
  .replace(/--.*$/gm, "").toLowerCase();

const names = (pattern: RegExp) => [...sql.matchAll(pattern)].map((match) => match[1]);
// Tables that exist once every migration has run (a later one may drop a table).
const dropped = new Set(names(/drop table public\.(\w+)/g));
const live = (tables: (string | undefined)[]) => tables.filter((table) => table && !dropped.has(table));
const created = live(names(/create table public\.(\w+)/g));
const grantsTo = (role: string) => [...sql.matchAll(/grant ([^;]+?) on public\.(\w+) to ([^;]+);/g)]
  .filter((match) => (match[3] ?? "").split(",").map((name) => name.trim()).includes(role))
  .map((match) => ({ privileges: match[1] ?? "", table: match[2] ?? "" }));

describe("database migrations", () => {
  it("quote every function body with $$ (a script once turned one into a single $; Jimmy's C1)", () => {
    expect(sql).not.toMatch(/\bas \$(?!\$)/);
    for (const file of readdirSync(dir).filter((name) => name.endsWith(".sql"))) {
      const dollars = readFileSync(path.join(dir, file), "utf8").match(/\$\$/g) ?? [];
      expect(dollars.length % 2, file).toBe(0);
    }
  });
  it("enable row level security on every table they create", () => {
    expect(created.length).toBeGreaterThan(0);
    expect(live(names(/alter table public\.(\w+) enable row level security/g)).sort()).toEqual([...created].sort());
  });
  it("keep the anonymous-access check's table list complete", () => {
    expect([...checkedTables].sort()).toEqual([...created].sort());
  });
  it("grant members SELECT on every table that has a member read policy", () => {
    const policies = live(names(/create policy "[^"]+" on public\.(\w+)\s+for select to authenticated/g));
    const readable = live(grantsTo("authenticated").filter((grant) => /\bselect\b/.test(grant.privileges)).map((grant) => grant.table));
    expect(policies.length).toBeGreaterThan(0);
    expect(readable.sort()).toEqual([...new Set(policies)].sort());
  });
  it("never let any role change or remove ledger rows, or delete from any table", () => {
    const all = [...grantsTo("authenticated"), ...grantsTo("service_role"), ...grantsTo("anon")];
    expect(all.filter((grant) => /\b(delete|truncate|all)\b/.test(grant.privileges))).toEqual([]);
    expect(all.filter((grant) => grant.table === "points_ledger" && /\bupdate\b/.test(grant.privileges))).toEqual([]);
  });
});
