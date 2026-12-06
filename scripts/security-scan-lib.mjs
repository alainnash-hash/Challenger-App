/**
 * Security Watch Part 3: the weekly GitHub Action's brain (Wanda, 12 Nov 2026). Pure functions, no network, no secrets: they turn the three raw results
 * (npm audit JSON, a gitleaks report, a scan of the code for outside hosts) into the small summary /api/security-report accepts, and sign it.
 *
 * The summary holds COUNTS AND IDS ONLY. A gitleaks finding is reduced to rule id, file path, line and a short commit id; the matched text is never read.
 * Anything that would not pass the endpoint's patterns is cleaned here (so one odd file name cannot make the whole weekly report fail).
 * The same file is kept in both repos (ahp-sync and ahp-pulse-web).
 *
 * Rewards copy (Security Watch for Rewards, Part A, 4 Dec 2026): copied from ahp-pulse-web origin/main. Two changes only: TypeScript files
 * (.ts, .tsx) are scanned too, and test files (*.test.*) are skipped, because the Rewards app is TypeScript with its tests beside the code.
 */
import { createHmac } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

export const CAPS = { advisories: 50, findings: 50, hosts: 100, unknown: 50 };
const RANK = { info: 0, low: 1, moderate: 2, high: 3, critical: 4 };
const SEV = Object.keys(RANK);
const clean = (s, re, max) => String(s ?? '').replace(re, '_').slice(0, max);

/** npm audit --json (npm 7+) → { total, critical, high, moderate, low, info, advisories: [{ id, package, severity }] } */
export function summariseAudit(audit) {
  const counts = { total: 0, critical: 0, high: 0, moderate: 0, low: 0, info: 0 };
  const m = audit?.metadata?.vulnerabilities;
  const vulns = audit?.vulnerabilities && typeof audit.vulnerabilities === 'object' ? audit.vulnerabilities : {};
  if (m && typeof m === 'object') { for (const k of Object.keys(counts)) counts[k] = Number.isInteger(m[k]) ? m[k] : 0; }
  else { for (const v of Object.values(vulns)) { if (SEV.includes(v?.severity)) { counts[v.severity]++; counts.total++; } } }
  const seen = new Map();
  for (const [name, v] of Object.entries(vulns)) {
    for (const via of Array.isArray(v?.via) ? v.via : []) {
      if (!via || typeof via !== 'object' || !SEV.includes(via.severity)) continue;   // a string "via" only points at another package
      const ghsa = /GHSA(-[a-z0-9]{4}){3}/i.exec(String(via.url ?? ''))?.[0];
      const id = clean(ghsa ?? `npm:${via.source ?? 'unknown'}`, /[^A-Za-z0-9:._-]/g, 60);
      const pkg = clean(via.name ?? name, /[^@A-Za-z0-9/._-]/g, 80);
      const key = `${id}|${pkg}`;
      if (!seen.has(key) || RANK[via.severity] > RANK[seen.get(key).severity]) seen.set(key, { id, package: pkg, severity: via.severity });
    }
  }
  const advisories = [...seen.values()].sort((a, b) => RANK[b.severity] - RANK[a.severity] || a.id.localeCompare(b.id)).slice(0, CAPS.advisories);
  return { ...counts, advisories };
}

/** A gitleaks JSON report (an array) → { tool, commitsScanned, count, findings: [{ rule, file, line, commit }] }. Only RuleID, File, StartLine and Commit are read. */
export function summariseGitleaks(report, commitsScanned) {
  const rows = Array.isArray(report) ? report : [];
  const findings = rows.slice(0, CAPS.findings).map((r) => {
    const commit = String(r?.Commit ?? '').toLowerCase().slice(0, 12);
    return {
      rule: clean(r?.RuleID, /[^A-Za-z0-9._-]/g, 60) || 'unknown',
      file: clean(r?.File, /[^A-Za-z0-9/._@ -]/g, 200) || 'unknown',
      line: Number.isInteger(r?.StartLine) && r.StartLine >= 0 && r.StartLine <= 1e7 ? r.StartLine : 0,
      commit: /^[a-f0-9]{7,12}$/.test(commit) ? commit : '0000000',
    };
  });
  const n = Number(commitsScanned);
  return { tool: 'gitleaks', commitsScanned: Number.isInteger(n) && n >= 0 && n <= 1e7 ? n : 0, count: rows.length, findings };
}

const HOST_RE = /https?:\/\/([A-Za-z0-9][A-Za-z0-9.-]*[A-Za-z0-9])/g;
const SKIP_DIRS = new Set(['node_modules', '.git', 'test', 'outputs', '.netlify', 'archive']);
const SCAN_EXT = /^(?!.*\.test\.).*\.(js|mjs|cjs|ts|tsx|html|css)$/;

/** Every file under `dirs` (relative to root) that might name an outside host. */
export function listScanFiles(root, dirs) {
  const out = [];
  const walk = (dir) => {
    let names; try { names = readdirSync(dir); } catch { return; }
    for (const name of names) {
      if (SKIP_DIRS.has(name)) continue;
      const p = join(dir, name); let st; try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) walk(p); else if (SCAN_EXT.test(name) && st.size < 8 * 1024 * 1024) out.push(p);
    }
  };
  for (const d of dirs) walk(join(root, d));
  return out.map((p) => relative(root, p).replaceAll('\\', '/'));
}

/**
 * The outside hosts the code names. `allow` is docs/data-out.json: { hosts: [{ host, why }], notCalls: [host or *.suffix] }. A host matches exactly, or a `*.suffix` entry.
 * → { hosts: [allowed hosts that appear], unknown: [hosts that appear and are on neither list] }. A host with no dot, or a reserved test name, is not a host.
 */
export function scanHosts(texts, allow) {
  const exact = new Set((allow?.hosts ?? []).map((h) => String(h.host).toLowerCase()));
  const skip = (allow?.notCalls ?? []).map((h) => String(h).toLowerCase());
  const matches = (list, host) => list.some((e) => (e.startsWith('*.') ? host.endsWith(e.slice(1)) : e === host));
  const found = new Set();
  for (const text of texts) for (const m of String(text).matchAll(HOST_RE)) found.add(m[1].toLowerCase());
  const hosts = [], unknown = [];
  for (const h of [...found].sort()) {
    if (!h.includes('.') || /\.(test|invalid|example|localhost)$/.test(h) || matches(skip, h)) continue;
    if (!/^[a-z0-9]([a-z0-9.-]{0,98}[a-z0-9])?$/.test(h)) continue;
    (exact.has(h) || matches([...exact].filter((e) => e.startsWith('*.')), h) ? hosts : unknown).push(h);
  }
  return { hosts: hosts.slice(0, CAPS.hosts), unknown: unknown.slice(0, CAPS.unknown) };
}

export function scanHostsInRepo(root, dirs, allow) {
  return scanHosts(listScanFiles(root, dirs).map((f) => { try { return readFileSync(join(root, f), 'utf8'); } catch { return ''; } }), allow);
}

export function buildReport({ repo, runId, now = new Date(), audit, gitleaks, commitsScanned, outbound }) {
  return {
    v: 1, repo, runId: clean(runId, /[^A-Za-z0-9._-]/g, 64) || 'manual', generatedAt: now.toISOString().replace(/\.\d+Z$/, 'Z'),
    audit: summariseAudit(audit), secrets: summariseGitleaks(gitleaks, commitsScanned), outbound,
  };
}

/** → { body, headers } for POST /api/security-report: hex HMAC-SHA256 of `${time}.${body}` with the shared secret. */
export function signReport(report, secret, nowMs = Date.now()) {
  const body = JSON.stringify(report), time = String(Math.floor(nowMs / 1000));
  return { body, headers: { 'content-type': 'application/json', 'x-report-time': time, 'x-report-signature': createHmac('sha256', secret).update(`${time}.${body}`).digest('hex') } };
}
