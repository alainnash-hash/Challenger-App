import { z } from "zod";
import { attendanceEventSchema } from "./attendance";
import { membershipChangedEventSchema } from "./membership";

// One signed batch from ahp-sync may mix attended days and membership
// changes. Any type Rewards doesn't know makes the whole batch invalid (400),
// as agreed: new types are added on both sides first.
export const ahpSyncWebhookSchema = z.object({
  events: z.array(z.discriminatedUnion("type", [attendanceEventSchema, membershipChangedEventSchema])).min(1).max(500),
}).strict();
