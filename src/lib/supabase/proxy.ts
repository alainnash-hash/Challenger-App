import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/database.types";
import { getPublicEnv } from "@/lib/env";
import { privateAuthResponse } from "@/lib/auth/http";
import { sessionCookieOptions } from "./cookies";

export async function updateSession(request: NextRequest, forwardHeaders: Record<string, string> = {}) {
  const makeResponse = () => {
    // Copy after any cookie refresh so the page sees the new session.
    const headers = new Headers(request.headers);
    Object.entries(forwardHeaders).forEach(([name, value]) => headers.set(name, value));
    const response = privateAuthResponse(NextResponse.next({ request: { headers } }));
    if (request.nextUrl.pathname === "/auth/callback") response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  };
  let response = makeResponse();
  try {
    const env = getPublicEnv();
    const client = createServerClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
      cookieOptions: sessionCookieOptions(request.nextUrl.protocol === "https:"),
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet, cacheHeaders) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = makeResponse();
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(cacheHeaders).forEach(([name, value]) => response.headers.set(name, value));
        },
      },
    });
    await client.auth.getClaims();
  } catch {
    // Protected pages independently verify the user and fail closed.
  }
  return privateAuthResponse(response);
}
