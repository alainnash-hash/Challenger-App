// The sync's feed of members' own recovery room logs (contract agreed with the sync, 10 Dec 2026; the sync's reader is
// ahp-sync src/rewards/recovery.js, which checks the answer STRICTLY: any extra or missing field rejects the page).
//   GET /api/admin/recovery-logs?since=<seq>&limit=<n>
//   -> { v: 1, logs: [{ id, seq, member, day, source, createdAt, removedAt, removedBy }], next }
// Logs with seq > since, by seq ascending, at most limit (default and most 500); next = the highest seq on the page, or
// since when it is empty. Pure: no I/O here.
export const RECOVERY_FEED_MAX = 500;

export type RecoveryLogRow = {
  id: string; seq: number | string; member: string; day: string; source: string;
  created_at: string; removed_at: string | null; removed_by: string | null;
};
export type RecoveryLog = {
  id: string; seq: number; member: string; day: string; source: "qr" | "app";
  createdAt: string; removedAt: string | null; removedBy: "member" | "staff" | null;
};

const whole = /^(0|[1-9]\d{0,14})$/;
// -> { since, limit } or null for a bad request. since is required; limit defaults to 500 and is capped there.
export function feedQuery(params: URLSearchParams): { since: number; limit: number } | null {
  const since = params.get("since");
  if (since === null || !whole.test(since)) return null;
  const rawLimit = params.get("limit");
  if (rawLimit !== null && (!whole.test(rawLimit) || Number(rawLimit) < 1)) return null;
  return { since: Number(since), limit: Math.min(rawLimit === null ? RECOVERY_FEED_MAX : Number(rawLimit), RECOVERY_FEED_MAX) };
}

const iso = (value: string) => {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw new Error("bad recovery log time");
  return new Date(time).toISOString();
};

// One stored row in the contract's shape, field by field (nothing else is ever copied). Throws on a row the database
// should never hold, so a broken row makes the page fail (503) rather than reach the sync half-right.
export function feedRow(row: RecoveryLogRow): RecoveryLog {
  const seq = Number(row.seq);
  if (!Number.isSafeInteger(seq) || seq < 1) throw new Error("bad recovery log seq");
  if (row.source !== "qr" && row.source !== "app") throw new Error("bad recovery log source");
  if (row.removed_by !== null && row.removed_by !== "member" && row.removed_by !== "staff") throw new Error("bad recovery log remover");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.day)) throw new Error("bad recovery log day");
  return {
    id: row.id, seq, member: row.member, day: row.day, source: row.source,
    createdAt: iso(row.created_at), removedAt: row.removed_at === null ? null : iso(row.removed_at), removedBy: row.removed_by,
  };
}

export function feedPage(rows: RecoveryLogRow[], since: number) {
  const logs = rows.map(feedRow);
  // The query asks for exactly this; checked again so the sync never gets a page it would refuse.
  logs.reduce((last, log) => { if (log.seq <= last) throw new Error("recovery logs out of order"); return log.seq; }, since);
  return { v: 1 as const, logs, next: logs.length ? logs[logs.length - 1]!.seq : since };
}
