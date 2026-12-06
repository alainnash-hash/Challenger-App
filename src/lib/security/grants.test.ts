// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { tables as checkedTables } from "../../../scripts/check-rls.mjs";
import { expectedGrants } from "../../../scripts/pglite-db.mjs";
import expected from "./expected-grants.json";
import { grantsAnswer, grantsDifferences, grantsReportSchema, MAX_DIFFERENCES } from "./grants";
import { KNOWN_LEDGER_SOURCES } from "./known-sources";

// Security Watch Part A, design tests 9, 10 and the known-source list (RW11).
const dir = path.resolve(process.cwd(), "supabase/migrations");
const migrations = readdirSync(dir).filter((file) => file.endsWith(".sql")).sort();

describe("expected-grants.json", () => {
  it("is exactly what the migrations produce (else: npm run security:expected-grants)", async () => {
    const rebuilt = await expectedGrants(dir);
    expect(expected.generatedFrom).toBe(rebuilt.generatedFrom);
    expect(grantsDifferences(grantsReportSchema.parse(expected.report), grantsReportSchema.parse(rebuilt.report))).toEqual([]);
    expect(expected.report).toEqual(rebuilt.report);
  }, 120_000);
  it("is a names-only report of the right shape that covers every table the code knows, all with RLS on", () => {
    const report = grantsReportSchema.parse(expected.report);
    const tables = report.tables.filter((t) => t.kind === "table");
    expect(tables.map((t) => t.name).sort()).toEqual([...checkedTables].sort());
    expect(tables.every((t) => t.rls)).toBe(true);
    expect(JSON.stringify(report)).not.toMatch(/@|\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/);
  });
  it("lets nobody but the server role write or read security events", () => {
    const touching = expected.report.grants.filter((line) => /security_|record_security_event/.test(line));
    expect(touching).toEqual([]);
  });
  it("has every security function as definer with an empty search_path (the helper as invoker)", () => {
    const security = expected.report.functions.filter((line) => /security_/.test(line));
    expect(security.length).toBe(4);
    for (const line of security) expect(line, line).toMatch(/\|(definer|invoker)\|search_path=""$/);
    expect(security.filter((line) => line.includes("|invoker|"))).toEqual(['public.security_try_date(text)|invoker|search_path=""']);
  });
});

describe("grantsDifferences", () => {
  const report = grantsReportSchema.parse(expected.report);
  it("finds a missing table, an unknown table, and a missing or unknown function", () => {
    const live = structuredClone(report);
    live.tables = [...live.tables.filter((t) => t.name !== "members"), { name: "sneaky", kind: "table", rls: true, securityInvoker: null }];
    const [firstFn, ...restFns] = live.functions;
    live.functions = [...restFns, "public.sneaky()|invoker|"];
    expect(grantsDifferences(report, live)).toEqual([
      { kind: "table_missing", name: "members" }, { kind: "table_unknown", name: "sneaky" },
      { kind: "function_missing", name: firstFn!.split("|")[0] }, { kind: "function_unknown", name: "public.sneaky()" },
    ]);
  });
  it("finds a removed grant and an added policy", () => {
    const live = structuredClone(report);
    const [first, ...rest] = live.grants;
    live.grants = rest;
    live.policies.push("members|sneaky|select|anon");
    expect(grantsDifferences(report, live)).toEqual([
      { kind: "grant_removed", name: first!.split("|")[0], role: first!.split("|")[1], privilege: first!.split("|")[2] },
      { kind: "policy_added", name: "members|sneaky|select|anon" },
    ]);
  });
  it("names a definer turned invoker, and a dropped search_path (review L4)", () => {
    const live = structuredClone(report);
    const target = live.functions.find((line) => line.startsWith("public.security_signals("))!;
    live.functions = live.functions.map((line) => (line === target ? line.replace("|definer|search_path=\"\"", "|invoker|") : line));
    expect(grantsDifferences(report, live)).toEqual([
      { kind: "function_changed", name: target.split("|")[0], expected: 'definer|search_path=""', live: "invoker|" },
    ]);
  });
  it("always names a view that runs with its owner's rights, and never one with security_invoker (review M1)", () => {
    const live = structuredClone(report);
    live.tables.push({ name: "member_view", kind: "view", rls: false, securityInvoker: false },
      { name: "safe_view", kind: "view", rls: false, securityInvoker: true });
    expect(grantsDifferences(report, live)).toEqual([
      { kind: "table_unknown", name: "member_view" }, { kind: "table_unknown", name: "safe_view" },
      { kind: "view_not_invoker", name: "member_view" },
    ]);
  });
  it("caps the names it sends and says so", () => {
    const live = structuredClone(report);
    live.grants.push(...Array.from({ length: MAX_DIFFERENCES + 5 }, (_, i) => `t${i}|anon|select`));
    const answer = grantsAnswer(report, live, "x.sql");
    expect(answer.differences).toHaveLength(MAX_DIFFERENCES);
    expect(answer.truncated).toBe(true);
    expect(answer.counts).toEqual({ grant_added: MAX_DIFFERENCES + 5 });
  });
});

describe("known ledger sources (RW11)", () => {
  // Splits "a, f(b, c), 'd, e'" at its top-level commas.
  const split = (text: string) => {
    const parts: string[] = [];
    let depth = 0, quoted = false, start = 0;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (ch === "'") quoted = !quoted;
      else if (!quoted && ch === "(") depth += 1;
      else if (!quoted && ch === ")") depth -= 1;
      else if (!quoted && depth === 0 && ch === ",") { parts.push(text.slice(start, i)); start = i + 1; }
    }
    return [...parts, text.slice(start)].map((part) => part.trim());
  };
  // Every source_type a migration writes into the ledger: the value in the
  // source_type position of each insert, a literal or a CASE of literals.
  const written = new Set<string>();
  let inserts = 0;
  for (const file of migrations) {
    const sql = readFileSync(path.join(dir, file), "utf8").replace(/--.*$/gm, "");
    for (const insert of sql.matchAll(/insert into public\.points_ledger\s*\(([^)]*)\)\s*(?:values\s*\(([\s\S]*?)\)\s*(?:on conflict|;)|select([\s\S]*?)\bfrom\b)/g)) {
      inserts += 1;
      const position = split(insert[1]!).indexOf("source_type");
      const value = split(insert[2] ?? insert[3] ?? "")[position] ?? "";
      const literals = [...value.matchAll(/'([^']*)'/g)].map((m) => m[1]!).filter((x) => !/^(story|recipe)$/.test(x));
      expect(literals.length, `${file}: ${value}`).toBeGreaterThan(0);
      for (const literal of literals) written.add(literal);
    }
  }
  it("lists every source a migration writes", () => {
    expect(inserts).toBeGreaterThan(15);
    // The reader finds the sources it should (a slip in it would pass everything).
    expect(written.size).toBeGreaterThanOrEqual(8);
    expect([...written].filter((source) => !(KNOWN_LEDGER_SOURCES as readonly string[]).includes(source))).toEqual([]);
  });
});
