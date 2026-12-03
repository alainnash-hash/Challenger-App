import { notFound } from "next/navigation";
import { HomeDashboard } from "@/components/home-dashboard";
import { MissionsDashboard } from "@/components/missions-dashboard";

// Design review only: the approved mockups' sample numbers, so the filled
// states and their motion can be seen before real member data exists.
// Never served in production; nothing here comes from or goes to the database.
const sample = {
  displayName: "Nash",
  weeklyStreak: 6,
  points: 1240,
  history: ["completed", "completed", "completed", "completed", "completed", "completed", "missed", "missed"],
  core: { completed: 2, target: 3, days: [true, false, true, false, false, false, false] },
  entitlements: { recovery_access: true, included_coaching_per_week: 1 },
  bonusMissions: [{ kind: "recovery", points: 50 }, { kind: "coaching", points: 100 }],
  season: { label: "Summer season", name: "Summer Survivor", week: 3, weeks: 7, sessions: 5, target: 12, reward: "tee" },
};

export default function SamplePage() {
  if (process.env.VERCEL_ENV === "production") notFound();

  return (
    <>
      <p className="sample-banner" role="note">Sample data for design review. Not real member data.</p>
      <HomeDashboard data={sample} />
      <hr className="sample-divider" />
      <MissionsDashboard data={{ core: sample.core, entitlements: sample.entitlements, bonusMissions: sample.bonusMissions }} />
    </>
  );
}
