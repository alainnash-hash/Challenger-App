// The welcome splash's words (Nash's brief, 7 Dec). The summer copy runs until 26 Jan 2027 in Sydney,
// then the year-round copy takes over by itself. accent: the one word shown in AHP green.

export type WelcomePart = { text: string; accent?: true };
export type WelcomeCopy = { lines: [WelcomePart[], WelcomePart[]]; join: string };

// 26 Jan 2027 00:00 in Sydney (daylight time, UTC+11).
export const SUMMER_ENDS = Date.parse("2027-01-26T00:00:00+11:00");

const summer: WelcomeCopy = {
  lines: [[{ text: "Survive the " }, { text: "summer", accent: true }, { text: "." }], [{ text: "Earn your rewards." }]],
  join: "Join Summer Survivor",
};
const yearRound: WelcomeCopy = {
  lines: [[{ text: "Train. Earn." }], [{ text: "Get " }, { text: "rewarded", accent: true }, { text: "." }]],
  join: "Join AHP Rewards",
};

export function welcomeCopy(now: number): WelcomeCopy {
  return now < SUMMER_ENDS ? summer : yearRound;
}
