import { z } from "zod";

// The weekly drift check (design v2, section 7, RW20-RW22): the live catalogue,
// read by security_grants_report() (names and privileges, never rows), compared
// with src/lib/security/expected-grants.json, which `npm run
// security:expected-grants` builds from the migrations in PGlite. grants.test.ts
// rebuilds it the same way and fails the build when the file is out of date.

export const grantsReportSchema = z.object({
  // Tables, views, materialized views and foreign tables. securityInvoker: views only
  // (a view without it runs with its owner's rights and skips row-level security).
  tables: z.array(z.object({
    name: z.string(), kind: z.enum(["table", "view", "matview", "foreign"]), rls: z.boolean(), securityInvoker: z.boolean().nullable(),
  }).strict()),
  // "<table or table.column or function(args)>|<anon|authenticated>|<privilege>"
  grants: z.array(z.string()),
  // "<function(args)>|<definer|invoker>|<settings, e.g. search_path=\"\">"
  functions: z.array(z.string()),
  // "<table>|<policy>|<command>|<roles>"
  policies: z.array(z.string()),
}).strict();
export type GrantsReport = z.infer<typeof grantsReportSchema>;

export type GrantsDifference = {
  kind: "table_missing" | "table_unknown" | "rls_off" | "rls_on" | "view_not_invoker" | "grant_added" | "grant_removed"
    | "function_missing" | "function_unknown" | "function_changed" | "policy_added" | "policy_removed";
  name: string;
  role?: string;
  privilege?: string;
  /** function_changed: what the code expects and what the database has ("definer|search_path=..."). */
  expected?: string;
  live?: string;
};

export const MAX_DIFFERENCES = 200;

const added = (expected: string[], live: string[]) => { const known = new Set(expected); return live.filter((x) => !known.has(x)); };
const signatureOf = (line: string) => line.split("|")[0] ?? line;
const flagsOf = (line: string) => line.split("|").slice(1).join("|");

/** Every way the live catalogue differs from what the deployed code expects. Pure. */
export function grantsDifferences(expected: GrantsReport, live: GrantsReport): GrantsDifference[] {
  const out: GrantsDifference[] = [];
  const expectedTables = new Map(expected.tables.map((t) => [t.name, t]));
  const liveTables = new Map(live.tables.map((t) => [t.name, t]));
  for (const [name, want] of expectedTables) {
    const have = liveTables.get(name);
    if (!have) out.push({ kind: "table_missing", name });
    else if (want.rls && !have.rls) out.push({ kind: "rls_off", name });
    else if (!want.rls && have.rls) out.push({ kind: "rls_on", name });
  }
  for (const name of liveTables.keys()) if (!expectedTables.has(name)) out.push({ kind: "table_unknown", name });
  // A view that runs with its owner's rights is always worth saying, expected or not.
  for (const t of live.tables) if (t.kind === "view" && t.securityInvoker !== true) out.push({ kind: "view_not_invoker", name: t.name });
  const grant = (kind: "grant_added" | "grant_removed") => (line: string): GrantsDifference => {
    const [name = line, role, privilege] = line.split("|");
    return { kind, name, role, privilege };
  };
  out.push(...added(expected.grants, live.grants).map(grant("grant_added")));
  out.push(...added(live.grants, expected.grants).map(grant("grant_removed")));
  const expectedFns = new Map(expected.functions.map((line) => [signatureOf(line), line]));
  const liveFns = new Map(live.functions.map((line) => [signatureOf(line), line]));
  for (const [name, line] of expectedFns) {
    const have = liveFns.get(name);
    if (have === undefined) out.push({ kind: "function_missing", name });
    else if (have !== line) out.push({ kind: "function_changed", name, expected: flagsOf(line), live: flagsOf(have) });
  }
  for (const name of liveFns.keys()) if (!expectedFns.has(name)) out.push({ kind: "function_unknown", name });
  out.push(...added(expected.policies, live.policies).map((name) => ({ kind: "policy_added" as const, name })));
  out.push(...added(live.policies, expected.policies).map((name) => ({ kind: "policy_removed" as const, name })));
  return out;
}

/** The short answer the dashboard receives: counts by kind, and the names (capped). */
export function grantsAnswer(expected: GrantsReport, live: GrantsReport, generatedFrom: string, now = new Date()) {
  const differences = grantsDifferences(expected, live);
  const counts: Record<string, number> = {};
  for (const d of differences) counts[d.kind] = (counts[d.kind] ?? 0) + 1;
  return {
    generatedAt: now.toISOString(), expectedFrom: generatedFrom, ok: differences.length === 0, counts,
    differences: differences.slice(0, MAX_DIFFERENCES), truncated: differences.length > MAX_DIFFERENCES,
  };
}
