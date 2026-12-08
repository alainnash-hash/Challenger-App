import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/database.types";
import { getPublicEnv } from "@/lib/env";
import { privateAuthResponse } from "@/lib/auth/http";
import { rateLimitGuard } from "./auth-fetch";
import { sessionCookieOptions } from "./cookies";

// signedOutTo: where to send someone with no session (Home sends them to the welcome splash, Nash 7 Dec). Only a
// definite "no session" redirects; if the check itself fails, the page shows its own error instead.
export async function updateSession(request: NextRequest, forwardHeaders: Record<string, string> = {}, { signedOutTo }: { signedOutTo?: string } = {}) {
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
    const guard = rateLimitGuard();
    const client = createServerClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
      cookieOptions: sessionCookieOptions(request.nextUrl.protocol === "https:"),
      global: { fetch: guard.fetch },
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(allCookies, cacheHeaders) {
          const cookiesToSet = guard.keep(allCookies);
          if (cookiesToSet.length === 0) return;
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = makeResponse();
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          Object.entries(cacheHeaders).forEach(([name, value]) => response.headers.set(name, value));
        },
      },
    });
    const { data, error } = await client.auth.getClaims();
    if (signedOutTo && !error && !data?.claims) {
      const to = request.nextUrl.clone();
      to.pathname = signedOutTo;
      to.search = "";
      const redirect = NextResponse.redirect(to);
      // Any cookie the check cleared is cleared on the way out too.
      response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
      return privateAuthResponse(redirect);
    }
  } catch {
    // Protected pages independently verify the user and fail closed.
  }
  return privateAuthResponse(response);
}
