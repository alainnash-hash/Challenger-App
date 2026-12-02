import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/lib/database.types";
import { getPublicEnv } from "@/lib/env";
import { privateAuthResponse } from "@/lib/auth/http";

export async function updateSession(request: NextRequest) {
  const makeResponse = () => {
    const response = privateAuthResponse(NextResponse.next({ request }));
    if (request.nextUrl.pathname === "/auth/callback") response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  };
  let response = makeResponse();
  try {
    const env = getPublicEnv();
    const client = createServerClient<Database>(env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, {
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
