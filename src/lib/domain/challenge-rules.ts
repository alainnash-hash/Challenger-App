// Evan's member-facing rules for the Summer Survivor challenges (his roadmap PDF,
// 4 Dec; Nash, 7 Dec: "make sure to add the challenges from that pdf i sent last
// week"). Kept here as content, keyed by the challenge's title as the season holds
// it, so the database body stays the short line. A challenge renamed in the admin
// builder simply shows its body until its rules are added here. Points come from
// the mission row and the deadline from its week, never from this file.
export type ChallengeRules = {
  hype: string;
  todo: string[];
  // Christmas Countdown 25: the 12 exercises, in order.
  exercises?: string[];
  proof: string;
  // Anything extra that sits beside the points (Bring the Fam's sign-up bonus).
  pointsNote?: string;
};

export const challengeRules: Record<string, ChallengeRules> = {
  "Summer Benchmark": {
    hype: "Leave a number you can beat.",
    todo: [
      "Complete the baseline test once this week: 1,000 m row for time.",
      "Scale it: 750 m, or 1,000 m with rests.",
    ],
    proof: "Enter your time in the app. A photo of the monitor or a staff witness also works.",
  },
  "Christmas Countdown 25": {
    hype: "12 exercises. 25 reps. Count it down.",
    todo: [
      "Complete it once this week: 12 Christmas exercises, 25 of each (reps, metres or calories, as listed), for time.",
      "35-minute cap. Coaches will scale any exercise, including chin-ups and Nordics.",
    ],
    exercises: [
      "Santa Sled Push: 25 m",
      "Candy Cane Cable Crunch",
      "Frosty Bike (Assault bike): 25 cal",
      "Chimney Chin-ups (scale with band or assisted)",
      "Present Push-ups (scale on knees or incline)",
      "Ho Ho Hack Squats (hack squat machine)",
      "Reindeer Row (rowing machine): 25 cal",
      "Dashing Through the Seated Row (cable or machine)",
      "Naughty List Nordics (Nordic hamstring curls; scale with band assist or partial range)",
      "Rudolph Rear Delt Fly (DB or cable)",
      "Gingerbread Glute Drive (hip thrusts)",
      "Pec the Halls (pec deck)",
    ],
    proof: "A gym scan the same day. The app checks it automatically.",
  },
  "Festive Fuel": {
    hype: "Christmas week, still fuelled. Show your plate.",
    todo: [
      "On 4 of the 7 days, post a meal-prep or plated-meal photo, or log your own protein target with a photo or food-log screenshot.",
      "Your target is your own plan or your coach’s. Works at home or away.",
    ],
    proof: "Once you’ve done 4 days, tick it in the app. Staff spot-check; they don’t audit macros.",
  },
  "The Summer K": {
    hype: "Don’t pause. Bank the K. We know we can’t all get to the gym this week with holidays and people being away. So let’s stay active, hit your 10k a day and post your steps. It’s the bare minimum.",
    todo: [
      "Hit 10,000 steps on at least 5 of the 7 days.",
      "Works at home, outdoors or away.",
    ],
    proof: "A screenshot of your daily or weekly step history (phone health app, Whoop or watch), with the dates showing so the days can be checked. Then tick it in the app.",
  },
  "Bring the Fam": {
    hype: "Start the year with someone. Bring a friend or family member in to train with you.",
    todo: [
      "Bring at least one friend or family member in to train with you this week.",
      "Guests sign the front desk waiver or do a normal sign-up. Each guest gets one free visit.",
    ],
    proof: "The front desk logs your guest against you, and staff tick it off.",
    pointsNote: "Plus 150 more if your guest signs up as a member by Sunday 17 January, 11:59pm. Staff check the sign-up and link it to you, once per new member.",
  },
  "2027 Game Plan": {
    hype: "Write the next eight weeks. Then book the check-in.",
    todo: [
      "Write three goals for the next 8 weeks.",
      "Book a short check-in with a coach by Sunday 17 January. The check-in itself can be later.",
    ],
    proof: "Submit your goals in the app or at reception. Your coach ticks the booking.",
  },
};

// The side quest (Evan's roadmap). Its award comes with Steve's benchmarks, so the
// app shows the rules only: nothing to press yet.
export const benchmarkSideQuest = {
  title: "Beat Your Benchmark",
  points: 50,
  todo: [
    "If you set a week-1 baseline, retest the 1,000 m row in week 6 and beat your number.",
    "Once only.",
  ],
  proof: "Enter your new time. It’s compared with your week-1 score automatically.",
} as const;

const deadlineDay = new Intl.DateTimeFormat("en-AU", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
// "Sunday 13 December, 11:59pm": the week's last day, from the season.
export function challengeDeadline(lastDay: string): string {
  return `${deadlineDay.format(new Date(`${lastDay}T00:00:00Z`))}, 11:59pm`;
}
