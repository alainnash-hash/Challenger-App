import "server-only";

import { createClient } from "@/lib/supabase/server";

export type AccountSession =
  | { status: "signed_in"; email: string | null }
  | { status: "signed_out" }
  | { status: "unavailable" };

// The member's own session, verified on the server: getClaims checks the
// token's signature with the project's public key, so no network call (speed,
// Nash 4 Dec). Writes still check with Supabase Auth. The email is shown only
// to that member, on their own Account page.
export async function getAccountSession(): Promise<AccountSession> {
  try {
    const client = await createClient();
    const { data, error } = await client.auth.getClaims();
    if (error) {
      return error.name === "AuthSessionMissingError" || [400, 401, 403].includes(error.status ?? 0)
        ? { status: "signed_out" } : { status: "unavailable" };
    }
    const claims = data?.claims;
    return claims?.sub ? { status: "signed_in", email: typeof claims.email === "string" ? claims.email : null } : { status: "signed_out" };
  } catch {
    return { status: "unavailable" };
  }
}

export async function getVerifiedSession(): Promise<AccountSession["status"]> {
  return (await getAccountSession()).status;
}
