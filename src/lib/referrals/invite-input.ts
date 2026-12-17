import { z } from "zod";

// The friend's form (Bring a friend v2, 17 Dec). Australian mobiles only, stored as +614XXXXXXXX so the sync can match
// them against the gym's member list. Names use the same letters rule as the database.
export const INVITE_CODE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;
const NAME = /^\p{L}[\p{L} .'-]*$/u;

export function normaliseAuMobile(raw: string): string | null {
  const compact = raw.replace(/[\s().-]/g, "");
  const match = /^(?:\+?61|0)?(4\d{8})$/.exec(compact);
  return match ? `+61${match[1]}` : null;
}

const name = z.string().transform((value) => value.trim().replace(/\s+/g, " ")).pipe(z.string().min(1).max(40).regex(NAME));

export const referralInviteSchema = z.object({
  code: z.string().transform((value) => value.trim().toUpperCase()).pipe(z.string().regex(INVITE_CODE)),
  firstName: name,
  lastName: name,
  email: z.string().transform((value) => value.trim().toLowerCase()).pipe(z.email().max(254)),
  mobile: z.string().transform((value, context) => {
    const mobile = normaliseAuMobile(value);
    if (!mobile) {
      context.addIssue({ code: "custom", message: "Enter an Australian mobile number." });
      return z.NEVER;
    }
    return mobile;
  }),
  consent: z.literal(true),
  // A field people never see. Anything in it means a bot: thank it and store nothing.
  website: z.string().max(500),
}).strict();
export type ReferralInviteInput = z.infer<typeof referralInviteSchema>;
