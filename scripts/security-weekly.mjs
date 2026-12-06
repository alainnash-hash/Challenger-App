/**
 * Security Watch Part 3: what the weekly GitHub Action runs after `npm audit` and gitleaks (Wanda, 12 Nov 2026).
 *
 *   node scripts/security-weekly.mjs --repo ahp-pulse-web --audit audit.json --gitleaks gitleaks.json --commits 1234 --run-id 98765 --dirs netlify,public,scripts
 *
 * DRY RUN is the default: it builds the summary and prints it (counts and ids only), and sends nothing. It sends only when DRY_RUN is exactly "false" AND
 * SECURITY_REPORT_SECRET and SECURITY_REPORT_URL are set. It ALWAYS exits 0: a weekly check must never block a merge or fail a deploy; a problem is printed as a plain line.
 * Nothing here reads, prints or sends a secret's value or any matched text.
 *
 * Rewards copy (Security Watch for Rewards, Part A, 4 Dec 2026): copied unchanged from ahp-pulse-web origin/main. The Action sends it as
 * repo "ahp-rewards", the name the dashboard's report reader accepts (Part B; not live when this was written). It stays in DRY RUN
 * (prints the summary, sends nothing) until the repository variable SECURITY_WATCH_SEND is "true".
 */
import { readFileSync } from 'node:fs';
import { buildReport, scanHostsInRepo, signReport } from './security-scan-lib.mjs';

const arg = (name, fallback = '') => { const i = process.argv.indexOf(`--${name}`); return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback; };
const readJson = (path, fallback) => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return fallback; } };

async function main() {
  const repo = arg('repo'), root = arg('root', process.cwd());
  const allow = readJson(`${root}/docs/data-out.json`, { hosts: [], notCalls: [] });
  const report = buildReport({
    repo, runId: arg('run-id', 'manual'), audit: readJson(arg('audit', 'audit.json'), {}), gitleaks: readJson(arg('gitleaks', 'gitleaks.json'), []),
    commitsScanned: arg('commits', '0'), outbound: scanHostsInRepo(root, arg('dirs', 'netlify,public,scripts').split(','), allow),
  });
  const a = report.audit, s = report.secrets, o = report.outbound;
  console.log(`security-weekly ${repo}: npm audit ${a.total} (critical ${a.critical}, high ${a.high}, moderate ${a.moderate}, low ${a.low}); gitleaks ${s.count} finding(s) over ${s.commitsScanned} commits; outside hosts ${o.hosts.length}, not on the allow-list ${o.unknown.length}`);
  for (const x of o.unknown) console.log(`  not on the allow-list: ${x}`);
  for (const x of s.findings) console.log(`  gitleaks: ${x.rule} in ${x.file}:${x.line} (${x.commit})`);
  if (process.env.DRY_RUN !== 'false') { console.log('DRY RUN: nothing was sent. The summary would be:'); console.log(JSON.stringify(report)); return; }
  const secret = process.env.SECURITY_REPORT_SECRET, url = process.env.SECURITY_REPORT_URL;
  if (!secret || !url) { console.log('Not sent: SECURITY_REPORT_SECRET or SECURITY_REPORT_URL is not set.'); return; }
  if (!/^https:\/\/[^/\s]+\/api\/security-report$/.test(url)) { console.log('Not sent: SECURITY_REPORT_URL must be https://<site>/api/security-report.'); return; }
  const { body, headers } = signReport(report, secret);
  const res = await fetch(url, { method: 'POST', headers, body, redirect: 'manual', signal: AbortSignal.timeout(20000) });
  console.log(`Sent: the dashboard answered ${res.status}${res.status === 409 ? ' (that run was already received)' : ''}.`);
}

main().catch((e) => { console.log(`security-weekly could not finish: ${e?.name ?? 'error'}. Nothing is blocked.`); }).finally(() => { process.exitCode = 0; });
