import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    const client = createAdminClient();
    const { data, error } = await client
      .from("settings")
      .select("timezone")
      .eq("id", true)
      .abortSignal(AbortSignal.timeout(5000))
      .single();

    if (error || !data?.timezone) {
      return Response.json({ ok: false, db: false }, { status: 503 });
    }
    return Response.json({ ok: true, db: true, timezone: data.timezone });
  } catch {
    return Response.json({ ok: false, db: false }, { status: 503 });
  }
}
