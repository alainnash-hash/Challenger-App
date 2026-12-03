import "server-only";

import type { User } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";

// Security review HIGH #1: linking must use an email the member proved with a
// sign-in code, not whatever their sign-in email says now (it could have been
// changed). After a code is checked, the server stores that email in the
// user's app_metadata, which members cannot edit. Only the code route records
// it: a sign-in link can also be an email-change confirmation, so it doesn't count.
export async function recordVerifiedEmail(userId: string, email: string, admin = createAdminClient()) {
  const { data, error } = await admin.auth.admin.getUserById(userId);
  if (error || !data.user) throw error ?? new Error("User not found");
  const { error: updateError } = await admin.auth.admin.updateUserById(userId, {
    app_metadata: { ...data.user.app_metadata, verified_email: email.trim().toLowerCase() },
  });
  if (updateError) throw updateError;
}

export function hasVerifiedEmail(user: Pick<User, "email" | "app_metadata">): boolean {
  const proven = user.app_metadata?.verified_email;
  return typeof proven === "string" && Boolean(user.email) && proven === user.email!.trim().toLowerCase();
}
