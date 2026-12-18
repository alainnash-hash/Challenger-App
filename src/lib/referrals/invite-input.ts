import { z } from "zod";

// The friend's form (Bring a friend v2, 17 Dec). Australian mobiles only, stored as +614XXXXXXXX so the sync can match
// them against the gym's member list. Names use the same letters rule as the database.
export const INVITE_CODE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/;
const NAME = /^\p{L}[\p{L} .'-]*$/u;
// Invisible marks a phone can paste in with a number or a name (direction marks, zero-width spaces, BOM).
const INVISIBLE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;

// Reads 0412 345 678, +61 412 345 678, +61 (0)412 345 678, 0061 412 345 678 and the like (review, 18 Dec).
export function normaliseAuMobile(raw: string): string | null {
  const compact = raw.replace(INVISIBLE, "").replace(/[\s().-]/g, "");
  const match = /^(?:(?:\+|00)?610?|0)?(4\d{8})$/.exec(compact);
  return match ? `+61${match[1]}` : null;
}

// One form of each letter (an accent typed as two characters becomes one), and the curly apostrophe phones type
// (O’Brien) becomes a plain one.
const name = z.string()
  .transform((value) => value.replace(INVISIBLE, "").normalize("NFC").replace(/[\u2018\u2019\u02BC]/g, "'").trim().replace(/\s+/g, " "))
  .pipe(z.string().min(1).max(40).regex(NAME));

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
