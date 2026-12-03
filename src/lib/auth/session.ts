import "server-only";

import { createClient } from "@/lib/supabase/server";

export type AccountSession =
  | { status: "signed_in"; email: string | null }
  | { status: "signed_out" }
  | { status: "unavailable" };

// The member's own session, verified with Supabase Auth on the server. The
// email is shown only to that member, on their own Account page.
export async function getAccountSession(): Promise<AccountSession> {
  try {
    const client = await createClient();
    const { data, error } = await client.auth.getUser();
    if (error) {
      return error.name === "AuthSessionMissingError" || [400, 401, 403].includes(error.status ?? 0)
        ? { status: "signed_out" } : { status: "unavailable" };
    }
    return data.user ? { status: "signed_in", email: data.user.email ?? null } : { status: "signed_out" };
  } catch {
    return { status: "unavailable" };
  }
}

export async function getVerifiedSession(): Promise<AccountSession["status"]> {
  return (await getAccountSession()).status;
}
