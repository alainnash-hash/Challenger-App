// Rebuilds src/lib/security/expected-grants.json from the migrations (scripts/pglite-db.mjs:
// every migration into PGlite after a stand-in for Supabase, then security_grants_report()).
// Names and privileges only. Run after any migration that adds or changes a table, view,
// function, grant or policy; grants.test.ts fails until you do.
//
//   npm run security:expected-grants
import { writeFileSync } from "node:fs";
import path from "node:path";
import { expectedGrants } from "./pglite-db.mjs";

const out = path.resolve(import.meta.dirname, "..", "src", "lib", "security", "expected-grants.json");
const expected = await expectedGrants();
writeFileSync(out, `${JSON.stringify(expected, null, 2)}\n`);
const r = expected.report;
console.log(`expected-grants.json: ${r.tables.length} tables and views, ${r.grants.length} grants, ${r.functions.length} functions, ${r.policies.length} policies (from ${expected.generatedFrom})`);
