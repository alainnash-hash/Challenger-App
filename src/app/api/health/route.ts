import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const environmentNames = new Set([
  "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY",
  "AHP_SYNC_BASE_URL", "AHP_SYNC_API_KEY", "AHP_SYNC_WEBHOOK_SECRET", "REWARDS_ADMIN_KEY", "CRON_SECRET",
  "REWARDS_SECURITY_KEY", "REWARDS_SECURITY_HASH_KEY",
]);
const databaseCodes = new Set(["42501", "PGRST116", "PGRST205", "PGRST301", "PGRST302", "PGRST303"]);

export async function GET() {
  let stage: "configuration" | "query" = "configuration";
  try {
    const client = createAdminClient();
    stage = "query";
    const { data, error, status } = await client
      .from("settings")
      .select("timezone")
      .eq("id", true)
      .abortSignal(AbortSignal.timeout(5000))
      .single();

    if (error || !data?.timezone) {
      // Log only allowlisted metadata; SDK errors can contain credentials or URLs.
      console.error("AHP health check failed", {
        stage: error ? "query" : "settings",
        status: Number.isInteger(status) && status >= 0 && status <= 599 ? status : null,
        code: error ? (databaseCodes.has(error.code) ? error.code : "other") : "missing_timezone",
      });
      return Response.json({ ok: false, db: false }, { status: 503 });
    }
    return Response.json({ ok: true, db: true, timezone: data.timezone });
  } catch (error) {
    const prefix = "Invalid or missing environment variables: ";
    const variables = stage === "configuration" && error instanceof Error && error.message.startsWith(prefix)
      ? error.message.slice(prefix.length).split(", ").filter((name) => environmentNames.has(name))
      : [];
    console.error("AHP health check failed", { stage, variables });
    return Response.json({ ok: false, db: false }, { status: 503 });
  }
}
