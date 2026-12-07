// Benchmarks ship dark (Jimmy, 7 Dec): one switch, BENCHMARKS.
//   off (the default, or anything unrecognised): nobody sees it and its routes answer 404.
//   test: only the members on BENCHMARKS_TEST_MEMBERS (ClubFit member numbers, comma separated), so the real
//         check can be run on live after the migration is applied.
//   on: every member.
// Pure rules only; the server side reads the environment and the member's number.
export type BenchmarksMode = "on" | "test" | "off";

export function benchmarksMode(raw: string | null | undefined): BenchmarksMode {
  const value = raw?.trim().toLowerCase();
  return value === "on" || value === "test" ? value : "off";
}

// "ASSE3129, 1043" -> ["asse3129", "1043"]. Member numbers are compared without regard to case.
export function testMembers(raw: string | null | undefined): string[] {
  return (raw ?? "").split(/[\s,;]+/).map((item) => item.trim().toLowerCase()).filter(Boolean);
}

export function benchmarksVisible(mode: BenchmarksMode, memberNumber: string | null | undefined, allowed: readonly string[]): boolean {
  if (mode === "on") return true;
  if (mode === "off") return false;
  const number = memberNumber?.trim().toLowerCase();
  return !!number && allowed.includes(number);
}
