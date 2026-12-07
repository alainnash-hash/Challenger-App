// A feature that ships dark (Jimmy, 7 Dec): one switch per feature, three settings.
//   off (the default, or anything unrecognised): nobody sees it.
//   test: only the members on the feature's TEST_MEMBERS list (ClubFit member numbers, comma separated), so the real
//         check can be run on live once the database side is applied.
//   on: every member.
// Pure rules only; the server side reads the environment and the member's number.
export type FeatureMode = "on" | "test" | "off";

export function featureMode(raw: string | null | undefined): FeatureMode {
  const value = raw?.trim().toLowerCase();
  return value === "on" || value === "test" ? value : "off";
}

// "ASSE3129, 1043" -> ["asse3129", "1043"]. Member numbers are compared without regard to case.
export function testMembers(raw: string | null | undefined): string[] {
  return (raw ?? "").split(/[\s,;]+/).map((item) => item.trim().toLowerCase()).filter(Boolean);
}

export function featureVisible(mode: FeatureMode, memberNumber: string | null | undefined, allowed: readonly string[]): boolean {
  if (mode === "on") return true;
  if (mode === "off") return false;
  const number = memberNumber?.trim().toLowerCase();
  return !!number && allowed.includes(number);
}
