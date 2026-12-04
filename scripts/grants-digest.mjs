import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// The part of the migrations that decides who may do what: grants and revokes,
// row-level security, policies, tables created or dropped, and function headers
// (a new function is runnable by PUBLIC until revoked). Its digest is stored in
// src/lib/security/expected-grants.json; grants.test.ts fails when the
// migrations' digest no longer matches, i.e. a migration changed grants and the
// file was not rebuilt with `npm run security:expected-grants`.

const PATTERNS = [
  /\b(?:grant|revoke)\s[^;]+;/g,
  /\balter table [^;]*row level security[^;]*;/g,
  /\b(?:create|drop|alter) policy [^;]+;/g,
  /\bcreate table (?:if not exists )?public\.\w+/g,
  /\bdrop table [^;]+;/g,
  /\bdrop function [^;]+;/g,
  /\bcreate (?:or replace )?function public\.\w+\s*\([\s\S]*?\)\s*returns/g,
  /\balter default privileges [^;]+;/g,
];

/** The grant-relevant statements of one migration, in file order, normalised. */
export function grantStatements(sql) {
  const text = sql.replace(/\r\n/g, "\n").replace(/--.*$/gm, "").toLowerCase().replace(/\s+/g, " ");
  const found = [];
  for (const pattern of PATTERNS) for (const match of text.matchAll(pattern)) found.push([match.index, match[0].trim()]);
  return found.sort((a, b) => a[0] - b[0]).map(([, statement]) => statement);
}

/** sha256 over every migration's grant statements, in file-name order. */
export function grantsDigest(migrationsDir) {
  const hash = createHash("sha256");
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
    hash.update(`${file}\n${grantStatements(readFileSync(path.join(migrationsDir, file), "utf8")).join("\n")}\n`);
  }
  return hash.digest("hex");
}
