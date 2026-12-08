import "server-only";

import { createServerClient } from "@supabase/ssr";
import { cookies, headers } from "next/headers";
import type { Database } from "@/lib/database.types";
import { getPublicEnv } from "@/lib/env";
import { rateLimitGuard } from "./auth-fetch";
import { sessionCookieOptions } from "./cookies";

export async function createClient() {
  const env = getPublicEnv();
  const guard = rateLimitGuard();
  const cookieStore = await cookies();
  // The platform sets this header itself; a visitor cannot downgrade someone else's cookies.
  const https = (await headers()).get("x-forwarded-proto")?.split(",")[0]?.trim() === "https";

  return createServerClient<Database>(
    env.NEXT_PUBLIC_SUPABASE_URL,
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    {
      cookieOptions: sessionCookieOptions(https),
      global: { fetch: guard.fetch },
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(allCookies) {
          const cookiesToSet = guard.keep(allCookies);
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options),
            );
          } catch {
            // Server Components cannot write cookies. The auth proxy refreshes
            // them before rendering; auth routes also return private/no-store.
          }
        },
      },
    },
  );
}
