import "server-only";

import { z } from "zod";
import { inviteQrSvg } from "@/lib/referrals/qr";
import { createClient } from "@/lib/supabase/server";

// The member's Bring a friend card (v2, Nash 17 Dec): their code, link and QR, the friends who scanned it, and the
// points a sign-up earns. The database picks the member from the session and says "off" while the card is switched off.
// Statuses (Nash, 18 Dec: points "Same day as the session"): invited, paid (the friend started a paid trial or
// membership and the points landed), closed (60 days passed, or the points were taken back after a refund).
const invite = z.object({
  id: z.string(),
  firstName: z.string(),
  invitedOn: z.string(),
  status: z.enum(["invited", "paid", "closed"]),
  points: z.number().int().nullable(),
});
export type Invite = z.infer<typeof invite>;
export type BringAFriend =
  | { kind: "off" }
  | { kind: "unavailable" }
  | { kind: "ok"; code: string; url: string; qrSvg: string; points: number; invites: Invite[] };

const codeAnswer = z.union([
  z.object({ result: z.enum(["off", "not_linked"]) }),
  z.object({ result: z.literal("ok"), code: z.string().regex(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/) }),
]);

function siteUrl(): string {
  return (process.env.AUTH_SITE_URL || "https://assetchallengerapp.vercel.app").replace(/\/+$/, "");
}

async function joinPoints(client: Awaited<ReturnType<typeof createClient>>): Promise<number | null> {
  const { data, error } = await client.from("settings").select("referral_card_on, referral_join_points").single();
  if (error || !data?.referral_card_on || !(data.referral_join_points > 0)) return null;
  return data.referral_join_points;
}

// Nothing shows unless the card is confirmed switched on (review, 18 Dec): a settings read that fails counts as off,
// so an outage never puts an error card in front of every member while Bring a friend hasn't launched.
export async function getBringAFriend(): Promise<BringAFriend> {
  let client: Awaited<ReturnType<typeof createClient>>;
  let points: number | null;
  try {
    client = await createClient();
    points = await joinPoints(client);
  } catch {
    return { kind: "off" };
  }
  if (points === null) return { kind: "off" };
  try {
    const code = await client.rpc("my_referral_code");
    if (code.error) return { kind: "unavailable" };
    const answer = codeAnswer.safeParse(code.data);
    if (!answer.success) return { kind: "unavailable" };
    if (answer.data.result !== "ok") return { kind: "off" };
    const list = await client.rpc("my_referral_invites");
    const invites = z.array(invite).max(50).safeParse(list.data);
    if (list.error || !invites.success) return { kind: "unavailable" };
    const url = `${siteUrl()}/r/${answer.data.code}`;
    return { kind: "ok", code: answer.data.code, url, qrSvg: await inviteQrSvg(url), points, invites: invites.data };
  } catch {
    return { kind: "unavailable" };
  }
}

// For the Missions card: the points a join earns while the card is on, otherwise null (nothing shows).
export async function bringAFriendPoints(): Promise<number | null> {
  try {
    return await joinPoints(await createClient());
  } catch {
    return null;
  }
}
