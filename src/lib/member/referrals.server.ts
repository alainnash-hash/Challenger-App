import "server-only";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

// The member's own "Bring a friend" list (migration 20261215020000), with their session: the database picks the member.
// Never throws: anything unreadable is "unavailable" and the card says so.
export const referralSchema = z.object({
  id: z.uuid(),
  name: z.string().min(1).max(60),
  addedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  state: z.enum(["named", "came_in", "joined"]),
  points: z.number().int().nullable(),
});
export type Referral = z.infer<typeof referralSchema>;
export type MyReferrals = { kind: "ok"; rows: Referral[] } | { kind: "unavailable" };

export async function getMyReferrals(): Promise<MyReferrals> {
  try {
    const client = await createClient();
    const { data, error } = await client.rpc("my_referrals");
    const rows = z.array(referralSchema).max(50).safeParse(data);
    return error || !rows.success ? { kind: "unavailable" } : { kind: "ok", rows: rows.data };
  } catch {
    return { kind: "unavailable" };
  }
}
