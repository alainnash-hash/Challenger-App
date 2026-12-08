import { guardAdmin, reply } from "@/lib/admin/http";
import { afterKey, decodeCursor, encodeCursor, exportTable, exportTables, selectList } from "@/lib/admin/export";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// The nightly backup's read-only export (Nash, 8 Dec; shape agreed with Wanda): no table → the manifest; a table → one
// page of its rows by key, with the cursor for the next. Pure read: no audit row, the log says only table and count.
const MAX_BYTES = 1_000_000;
const AUTH_USERS = { name: "auth.users", pk: ["id"], columns: ["id", "email"] };

export async function GET(request: Request) {
  const refused = await guardAdmin(request);
  if (refused) return refused;
  const params = new URL(request.url).searchParams;
  const name = params.get("table");
  if (name === null) return reply({ v: 1, tables: [...exportTables, AUTH_USERS].map(({ name, pk, columns }, order) => ({ name, pk, columns, order })) }, 200);

  const limit = Number(params.get("limit") ?? 500);
  if (!Number.isInteger(limit) || limit < 1 || limit > 1000) return reply({ code: "invalid_limit" }, 400);
  const table = name === AUTH_USERS.name ? AUTH_USERS : exportTable(name);
  if (!table) return reply({ code: "invalid_table" }, 400);
  const raw = params.get("cursor");
  const after = raw === null ? null : decodeCursor(raw, name === AUTH_USERS.name ? 1 : table.pk.length);
  if (raw !== null && !after) return reply({ code: "invalid_cursor" }, 400);
  const asOf = new Date().toISOString();

  try {
    const admin = createAdminClient();
    if (name === AUTH_USERS.name) {
      // The auth schema isn't in the data API: the admin API pages by number, so the cursor is the page.
      const page = after ? Number(after[0]) : 1;
      if (!Number.isInteger(page) || page < 1) return reply({ code: "invalid_cursor" }, 400);
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: limit });
      if (error) return reply({ error: "unavailable" }, 503);
      const rows = data.users.map((user) => ({ id: user.id, email: user.email ?? null }));
      console.info("export", name, rows.length);
      return reply({ v: 1, table: name, asOf, rows, nextCursor: rows.length === limit ? encodeCursor([page + 1]) : null }, 200);
    }

    const full = exportTable(name)!;
    let query = admin.from(full.name as never).select(selectList(full));
    if (after) query = query.or(afterKey(full.pk, after));
    for (const column of full.pk) query = query.order(column, { ascending: true });
    const { data, error } = await query.limit(limit);
    if (error) return reply({ error: "unavailable" }, 503);
    const all = (data ?? []) as unknown as Record<string, unknown>[];
    // A page over about 1 MB ends early; the cursor says where to carry on.
    const rows: Record<string, unknown>[] = [];
    let bytes = 0;
    for (const row of all) {
      bytes += JSON.stringify(row).length;
      if (rows.length > 0 && bytes > MAX_BYTES) break;
      rows.push(row);
    }
    const last = rows.at(-1);
    const more = rows.length < all.length || all.length === limit;
    console.info("export", name, rows.length);
    return reply({ v: 1, table: name, asOf, rows, nextCursor: more && last ? encodeCursor(full.pk.map((column) => last[column] as string)) : null }, 200);
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
