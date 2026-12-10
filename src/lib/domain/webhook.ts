import { z } from "zod";
import { attendanceEventSchema } from "./attendance";
import { gymMonthTotalEventSchema } from "./gym-month-total";
import { membershipChangedEventSchema } from "./membership";
import { tvTodayEventSchema } from "./tv-today";

// One signed batch from ahp-sync may mix attended days, membership changes and
// the gym's month total (which ahp-sync always sends in a request of its own).
// Any type Rewards doesn't know makes the whole batch invalid (400), as agreed:
// new types are added on both sides first.
export const ahpSyncWebhookSchema = z.object({
  events: z.array(z.discriminatedUnion("type", [attendanceEventSchema, membershipChangedEventSchema, gymMonthTotalEventSchema, tvTodayEventSchema])).min(1).max(500),
}).strict();
