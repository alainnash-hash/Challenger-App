import { z } from "zod";

// Manual recovery room logging (Nash, 8 and 11 Dec): a member whose plan includes the Recovery Room logs it once a day
// with a tap on Home or the QR poster in the room; it counts like a Recovery Room door scan. Pure: no I/O.

// What the database says about today (my_recovery_today).
export const recoveryTodaySchema = z.object({
  state: z.enum(["not_linked", "not_eligible", "staff", "open", "logged"]),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
}).strict();
export type RecoveryState = z.infer<typeof recoveryTodaySchema>["state"];
export type RecoveryToday = RecoveryState | "signed_out" | "unavailable";

// The tap is offered only to members who can use it: their plan has the Recovery Room and they compete.
export const canLogRecovery = (state: RecoveryToday): state is "open" | "logged" => state === "open" || state === "logged";

// The database's answers to a log or an undo, checked before anything is shown.
export const recoveryLogAnswerSchema = z.union([
  z.object({ result: z.literal("logged"), day: z.string(), points: z.number().int().safe() }).strict(),
  z.object({ result: z.literal("already"), day: z.string() }).strict(),
  z.object({ result: z.enum(["not_linked", "not_eligible", "staff"]) }).strict(),
]);
export const recoveryUndoAnswerSchema = z.union([
  z.object({ result: z.literal("removed"), points: z.number().int().safe() }).strict(),
  z.object({ result: z.enum(["none", "not_linked"]) }).strict(),
]);

// The words, the same on Home and on the QR page.
export const recoveryWords = {
  tap: "I used the recovery room today",
  logged: "Recovery room logged for today",
  enjoy: "Enjoy the recovery room.",
  already: "Already logged today",
  alreadyNote: "The recovery room counts once a day.",
  notEligible: "Your membership doesn’t include the Recovery Room.",
  staff: "Recovery logging is for members. Staff don’t log it here.",
  notLinked: "Link your gym membership to log the recovery room.",
  failed: "We couldn’t save that. Please try again.",
} as const;

export const pointsLine = (points: number) => (points > 0 ? `+${points} points. ${recoveryWords.enjoy}` : recoveryWords.enjoy);
