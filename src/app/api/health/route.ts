// Session 1, Step 12 adds the database check. Until then, report unavailable.
export function GET() {
  return Response.json({ ok: false, db: false }, { status: 503 });
}
