// Rebuilds src/lib/security/expected-grants.json: every migration, in order, into
// PGlite (real Postgres in WASM) after a small stand-in for Supabase (its roles,
// auth.uid, auth.users and its default privileges in public, so a new table or
// function starts as granted to anon, authenticated and service_role, as on the
// hosted project), then security_grants_report(). Names and privileges only.
//
//   npm run security:expected-grants -- <folder where @electric-sql/pglite is installed>
//
// PGlite is not a dependency of this app; point the script at any folder that has
// it (npm i @electric-sql/pglite@0.2.17 in a scratch folder outside the repo).
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { grantsDigest } from "./grants-digest.mjs";

const root = path.resolve(import.meta.dirname, "..");
const dir = path.join(root, "supabase", "migrations");
const out = path.join(root, "src", "lib", "security", "expected-grants.json");

export async function buildExpectedGrants(pgliteFolder, migrationsDir = dir, extraFiles = []) {
  const require = createRequire(path.join(path.resolve(pgliteFolder), "package.json"));
  const { PGlite } = await import(pathToFileURL(require.resolve("@electric-sql/pglite")).href);
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin;
    create schema auth; create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('app.uid', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated, service_role; grant usage on schema public to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
  `);
  const files = [...readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort().map((f) => path.join(migrationsDir, f)), ...extraFiles];
  for (const file of files) await db.exec(readFileSync(file, "utf8"));
  const report = (await db.query("select public.security_grants_report() as r")).rows[0].r;
  await db.close();
  return { v: 1, generatedFrom: path.basename(files.at(-1)), migrationsDigest: grantsDigest(migrationsDir), report };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const folder = process.argv[2];
  if (!folder) {
    console.log("Usage: npm run security:expected-grants -- <folder where @electric-sql/pglite is installed>");
    process.exitCode = 1;
  } else {
    const expected = await buildExpectedGrants(folder);
    writeFileSync(out, `${JSON.stringify(expected, null, 2)}\n`);
    console.log(`expected-grants.json: ${expected.report.tables.length} tables, ${expected.report.grants.length} grants, ${expected.report.functions.length} functions, ${expected.report.policies.length} policies (from ${expected.generatedFrom})`);
  }
}
