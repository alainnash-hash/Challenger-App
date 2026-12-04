import { z } from "zod";

// The weekly drift check (design v2, section 7, RW20-RW22): the live catalogue,
// read by security_grants_report() (names and privileges, never rows), compared
// with src/lib/security/expected-grants.json, which `npm run
// security:expected-grants` builds from the migrations. grants.test.ts fails the
// build when a migration changes grants and that file was not rebuilt.

export const grantsReportSchema = z.object({
  tables: z.array(z.object({ name: z.string(), rls: z.boolean() }).strict()),
  // "<table or table.column or function(args)>|<anon|authenticated>|<privilege>"
  grants: z.array(z.string()),
  functions: z.array(z.string()),
  // "<table>|<policy>|<command>|<roles>"
  policies: z.array(z.string()),
}).strict();
export type GrantsReport = z.infer<typeof grantsReportSchema>;

export type GrantsDifference = {
  kind: "table_missing" | "table_unknown" | "rls_off" | "rls_on" | "grant_added" | "grant_removed"
    | "function_missing" | "function_unknown" | "policy_added" | "policy_removed";
  name: string;
  role?: string;
  privilege?: string;
};

export const MAX_DIFFERENCES = 200;

const added = (expected: string[], live: string[]) => { const known = new Set(expected); return live.filter((x) => !known.has(x)); };

/** Every way the live catalogue differs from what the deployed code expects. Pure. */
export function grantsDifferences(expected: GrantsReport, live: GrantsReport): GrantsDifference[] {
  const out: GrantsDifference[] = [];
  const expectedTables = new Map(expected.tables.map((t) => [t.name, t.rls]));
  const liveTables = new Map(live.tables.map((t) => [t.name, t.rls]));
  for (const [name, rls] of expectedTables) {
    if (!liveTables.has(name)) out.push({ kind: "table_missing", name });
    else if (rls && !liveTables.get(name)) out.push({ kind: "rls_off", name });
    else if (!rls && liveTables.get(name)) out.push({ kind: "rls_on", name });
  }
  for (const name of liveTables.keys()) if (!expectedTables.has(name)) out.push({ kind: "table_unknown", name });
  const grant = (kind: "grant_added" | "grant_removed") => (line: string): GrantsDifference => {
    const [name = line, role, privilege] = line.split("|");
    return { kind, name, role, privilege };
  };
  out.push(...added(expected.grants, live.grants).map(grant("grant_added")));
  out.push(...added(live.grants, expected.grants).map(grant("grant_removed")));
  out.push(...added(live.functions, expected.functions).map((name) => ({ kind: "function_missing" as const, name })));
  out.push(...added(expected.functions, live.functions).map((name) => ({ kind: "function_unknown" as const, name })));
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
