// The finisher rule in words (Evan's season, 4 Dec: 20 sessions AND 600 points;
// Nash chose "Switch to Evan's"). Every number comes from the season row; a
// season without a points target reads as sessions only, like before.
const numbers = new Intl.NumberFormat("en-AU");

export type SeasonGoal = { sessions: number; target: number; points?: number | null; targetPoints?: number };

export const goalText = ({ target, targetPoints = 0 }: SeasonGoal) =>
  targetPoints > 0 ? `${numbers.format(target)} sessions and ${numbers.format(targetPoints)} points` : `${numbers.format(target)} sessions`;

// "12 of 20 sessions · 340 of 600 points"; the points half only when they were read.
export const progressText = ({ sessions, target, points, targetPoints = 0 }: SeasonGoal) =>
  `${numbers.format(sessions)} of ${numbers.format(target)} sessions`
  + (targetPoints > 0 && typeof points === "number" ? ` · ${numbers.format(Math.max(points, 0))} of ${numbers.format(targetPoints)} points` : "");

export const pointsReached = ({ points, targetPoints = 0 }: SeasonGoal) => targetPoints <= 0 || (typeof points === "number" && points >= targetPoints);

// A row time in seconds as m:ss (4:05).
export const formatTime = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
