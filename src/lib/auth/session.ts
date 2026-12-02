import "server-only";

import { createClient } from "@/lib/supabase/server";

export async function getVerifiedSession(): Promise<"signed_in" | "signed_out" | "unavailable"> {
  try {
    const client = await createClient();
    const { data, error } = await client.auth.getUser();
    if (error) {
      return error.name === "AuthSessionMissingError" || [400, 401, 403].includes(error.status ?? 0)
        ? "signed_out" : "unavailable";
    }
    return data.user ? "signed_in" : "signed_out";
  } catch {
    return "unavailable";
  }
}
