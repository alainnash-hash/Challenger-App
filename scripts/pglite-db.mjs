// Every migration, in order, into PGlite (real Postgres in WASM, a dev dependency) after a
// small stand-in for Supabase: its roles, auth.uid(), auth.users, and its default
// privileges in public (a new table or function starts granted to anon, authenticated and
// service_role, as on the hosted project; the migrations revoke what they must). Used by
// `npm run security:expected-grants` and the database tests (security-db.test.ts).
// Synthetic data only, in memory; nothing here reaches a real database.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";

export const MIGRATIONS_DIR = path.resolve(import.meta.dirname, "..", "supabase", "migrations");

export async function migratedDb(migrationsDir = MIGRATIONS_DIR) {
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
  const files = readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort();
  for (const file of files) {
    try { await db.exec(readFileSync(path.join(migrationsDir, file), "utf8")); }
    catch (error) { throw new Error(`migration ${file}: ${error instanceof Error ? error.message : String(error)}`); }
  }
  return { db, files };
}

/** The grants report these migrations produce, as expected-grants.json holds it. */
export async function expectedGrants(migrationsDir = MIGRATIONS_DIR) {
  const { db, files } = await migratedDb(migrationsDir);
  try {
    const report = (await db.query("select public.security_grants_report() as r")).rows[0].r;
    return { v: 2, generatedFrom: files.at(-1), report };
  } finally {
    await db.close();
  }
}
