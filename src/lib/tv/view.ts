import { z } from "zod";
import { badges, type BadgeId } from "@/lib/domain/badges";
import { challengeRules } from "@/lib/domain/challenge-rules";

// The gym wall TV (Nash, 10 Dec; design https://claude.ai/artifact/WJTP4CyAmHzZW6aYHNJY2N). tv_snapshot's answer,
// checked, and the scenes it makes. A scene with nothing to show is skipped (no birthdays today: no birthday scene),
// except the week and season boards: while a season runs they always show, empty places as skeletons (Nash, 10 Dec:
// "maybe just a skeleton for empty spots").

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const count = z.number().int().min(0);
const photo = z.uuid().nullable();
const name = z.string().min(1).max(80);
const boardRow = z.object({ place: z.number().int().min(1), name, sessions: count, points: z.number().int(), photo });

export const tvSnapshotSchema = z.object({
  today: day,
  goal: z.object({ month: day, target: z.number().int().min(1), current: count }).nullable(),
  checkins_today: count.nullable(),
  season: z.object({ name, ends_on: day, target_sessions: count, target_points: count }).nullable(),
  week: z.array(boardRow).max(20),
  standings: z.array(boardRow).max(20),
  all_time: z.array(z.object({ place: z.number().int().min(1), name, visits: count, photo })).max(20),
  // One a person (20261210030000): their newest badge this week and how many more they earned.
  wins: z.array(z.object({ name, badge: z.string(), more: count.default(0), photo })).max(10),
  birthdays: z.array(z.object({ first: z.string().max(40), lastInitial: z.string().max(1) })).max(50),
  challenge: z.object({ week: z.number().int().min(1), title: z.string(), body: z.string(), points: count.nullable(), ends_on: day }).nullable(),
  announcements: z.array(z.object({
    id: z.string(), title: z.string(), body: z.string(), date_line: z.string().nullable(),
    image: z.string().regex(/^\/tv\/[a-z0-9-]{1,60}\.(png|jpg|webp)$/).nullable(), image_label: z.string().nullable(),
  })).max(5),
});
export type TvSnapshot = z.infer<typeof tvSnapshotSchema>;

export type TvPerson = { place: number; name: string; value: number; unit: string; extra?: string; photo: string | null };
export type TvIcon = "visits" | "sun" | "pb" | "cake";
export type TvScene =
  | { kind: "goal"; name: string; title: string; current: number; target: number; percent: number; line: string; stats: { value: number; label: string }[] }
  | { kind: "board"; name: string; title: string; sub: string; rows: TvPerson[] }
  | { kind: "cards"; name: string; title: string; sub: string; tone: "wins" | "birthday"; cards: { icon: TvIcon; name: string; line: string; photo: string | null }[] }
  | { kind: "challenge"; name: string; kicker: string; title: string; line: string; days: string | null; qrTitle: string }
  | { kind: "announcement"; name: string; title: string; body: string; when: string | null; image: string | null; imageLabel: string | null };

const daysFrom = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const monthName = (month: string) => new Date(`${month}T00:00:00Z`).toLocaleString("en-AU", { month: "long", timeZone: "UTC" });
const chunks = <T,>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

function goalScene(s: TvSnapshot): TvScene | null {
  const goal = s.goal;
  if (!goal) return null;
  const monthEnd = new Date(Date.UTC(Number(goal.month.slice(0, 4)), Number(goal.month.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const daysLeft = Math.max(1, daysFrom(s.today, monthEnd) + 1);
  const reached = goal.current >= goal.target;
  const percent = Math.min(100, Math.round((goal.current / goal.target) * 100));
  const stats = [
    ...(s.checkins_today === null ? [] : [{ value: s.checkins_today, label: "check-ins today" }]),
    ...(reached ? [] : [{ value: Math.ceil((goal.target - goal.current) / daysLeft), label: "needed per day to hit the goal" }]),
  ];
  return {
    kind: "goal", name: "Gym goal", title: `${monthName(goal.month)} gym goal`, current: goal.current, target: goal.target, percent,
    line: reached ? "Goal reached. Every check-in still counts." : `${percent}% there with ${plural(daysLeft, "day")} to go. Every check-in counts.`,
    stats,
  };
}

const winIcon = (badge: string): TvIcon => (badge === "early-bird" ? "sun" : badge.startsWith("streak-") ? "visits" : "pb");

export function tvScenes(s: TvSnapshot): TvScene[] {
  const qrTitle = s.season ? `Join ${s.season.name}` : "Join AHP Rewards";
  const scenes: (TvScene | null)[] = [goalScene(s)];
  if (s.season) {
    scenes.push({ kind: "board", name: "This week", title: "This week's top 10", sub: "Points this week · Mon to Sun",
      rows: s.week.map((r) => ({ place: r.place, name: r.name, value: r.points, unit: "pts", photo: r.photo })) });
  }
  if (s.season) {
    const rule = s.season.target_points > 0
      ? `${s.season.target_sessions} sessions + ${s.season.target_points} points`
      : plural(s.season.target_sessions, "session");
    scenes.push({ kind: "board", name: "Season", title: "Race to the singlet", sub: `${rule} wins the ${s.season.name} singlet`,
      rows: s.standings.map((r) => ({ place: r.place, name: r.name, value: r.points, unit: "pts", extra: `${r.sessions} sess.`, photo: r.photo })) });
  }
  if (s.all_time.length > 0) {
    scenes.push({ kind: "board", name: "All time", title: "Most visits, all time", sub: "The regulars who built this place",
      rows: s.all_time.map((r) => ({ place: r.place, name: r.name, value: r.visits, unit: "visits", photo: r.photo })) });
  }
  if (s.wins.length > 0) {
    scenes.push({ kind: "cards", name: "Milestones", title: "This week's wins", sub: "Badges earned this week", tone: "wins",
      cards: s.wins.slice(0, 6).map((w) => ({ icon: winIcon(w.badge), name: w.name, line: `${badges[w.badge as BadgeId] ?? "New badge"}${w.more > 0 ? ` · +${w.more} more` : ""}`, photo: w.photo })) });
  }
  for (const group of chunks(s.birthdays, 6)) {
    scenes.push({ kind: "cards", name: "Birthdays", title: "Happy birthday", sub: "Give them a high five today", tone: "birthday",
      cards: group.map((b) => ({ icon: "cake", name: b.lastInitial ? `${b.first} ${b.lastInitial}.` : b.first, line: "Birthday today", photo: null })) });
  }
  for (const a of s.announcements) {
    scenes.push({ kind: "announcement", name: "Announcement", title: a.title, body: a.body, when: a.date_line, image: a.image, imageLabel: a.image_label });
  }
  if (s.challenge) {
    const left = daysFrom(s.today, s.challenge.ends_on) + 1;
    const rules = challengeRules[s.challenge.title];
    scenes.push({ kind: "challenge", name: "Challenge",
      kicker: `Week ${s.challenge.week} challenge${s.challenge.points ? ` · ${s.challenge.points} points` : ""}`,
      title: s.challenge.title, line: rules ? rules.todo.join(" ") : s.challenge.body,
      days: left <= 1 ? "Last day" : `${left} days left`, qrTitle });
  }
  const shown = scenes.filter((scene): scene is TvScene => scene !== null);
  // Nothing to show yet (between seasons, say): the join code on its own.
  return shown.length > 0 ? shown : [{ kind: "challenge", name: "Join", kicker: "AHP Rewards", title: "Scan to join",
    line: "Missions, streaks and rewards all summer long.", days: null, qrTitle }];
}
