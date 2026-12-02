import { createClient } from "@/lib/supabase/server";
import { privateAuthResponse } from "@/lib/auth/http";
import { callbackCodeSchema } from "@/lib/domain/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = new URL(request.url);
  // Relative destinations retain the browser's origin behind Next/Vercel proxies.
  const failure = () => privateAuthResponse(new Response(null, { status: 303, headers: { Location: "/join?error=invalid_link", "Referrer-Policy": "no-referrer" } }));
  const code = callbackCodeSchema.safeParse(url.searchParams.get("code"));
  if (!code.success || url.searchParams.getAll("code").length !== 1) return failure();
  try {
    const client = await createClient();
    const { data, error } = await client.auth.exchangeCodeForSession(code.data);
    if (error || !data.session) return failure();
    return privateAuthResponse(new Response(null, { status: 303, headers: { Location: "/account", "Referrer-Policy": "no-referrer" } }));
  } catch {
    return failure();
  }
}
