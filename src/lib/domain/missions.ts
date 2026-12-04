import { z } from "zod";
import { homeDashboardSchema } from "./home";

// Display inputs only; the future server adapter must verify gym membership.
export const missionsDashboardSchema = homeDashboardSchema.pick({
  core: true,
  entitlements: true,
  bonusMissions: true,
  season: true,
  workouts: true,
});

export type MissionsDashboardData = z.infer<typeof missionsDashboardSchema>;
