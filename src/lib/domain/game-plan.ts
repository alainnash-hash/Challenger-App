// The 2027 Game Plan (Evan's week-6 challenge, 11 to 17 Jan): the member writes three goals for the next eight
// weeks, private to them and their coach, and books a short coach check-in that the coach ticks off. The three
// goals are saved by the survivor/game-plan action (fields goal1 to goal3, each 1 to 140 characters).
export const GOAL_COUNT = 3;
export const GOAL_MAX = 140;
export const goalFields = ["goal1", "goal2", "goal3"] as const;

// What the member sees for each answer the action can give.
export const gamePlanMessages: Record<string, { text: string; tone: "good" | "info" }> = {
  saved: { text: "Goals saved.", tone: "good" },
  invalid: { text: `Write all three goals, up to ${GOAL_MAX} characters each.`, tone: "info" },
  not_current: { text: "Your membership isn’t current, so Survivor is paused. Please see reception.", tone: "info" },
  not_linked: { text: "Link your membership first", tone: "info" },
  not_joined: { text: "Join Survivor first", tone: "info" },
  not_running: { text: "Summer Survivor isn’t running right now.", tone: "info" },
  limited: { text: "That’s a lot at once. Please wait a minute.", tone: "info" },
  unavailable: { text: "That didn’t go through. Please try again.", tone: "info" },
};
export const gamePlanOutcomes = Object.keys(gamePlanMessages);

// An answer we don't know is never shown as saved.
export function gamePlanMessage(outcome: string) {
  return Object.hasOwn(gamePlanMessages, outcome) ? gamePlanMessages[outcome]! : gamePlanMessages.unavailable!;
}

// The three goals as typed: trimmed, each 1 to 140 characters. Null names the first one that's wrong.
export function checkGoals(goals: readonly string[]): { ok: true; goals: string[] } | { ok: false; field: number } {
  const trimmed = goals.map((goal) => goal.trim());
  const bad = trimmed.findIndex((goal) => goal.length < 1 || goal.length > GOAL_MAX);
  return trimmed.length === GOAL_COUNT && bad < 0 ? { ok: true, goals: trimmed } : { ok: false, field: Math.max(bad, 0) };
}
