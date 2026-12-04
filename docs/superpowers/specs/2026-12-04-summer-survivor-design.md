# Summer Survivor in the app: design (4 Dec 2026)

Source rules: `D:/Project Folder/ahp-sync/outputs/rewards-connect/SUMMER-SURVIVOR-RULES-2026-12-04.md`
(Nash with Jimmy, 4 Dec). Nash: launch is 7 Dec, but "at least we have a working app full or 90% function today".
App missions happen in Community: "for that we have the community tab we make sure they interact there".

## Intent
Keep members training through the holidays (gym goal: keep at least 80% of November's revenue). Summer
Survivor gives every member a visible target (12 sessions, 7 Dec to 25 Jan), a weekly mission, and a
reason to talk to each other in Community.

**Anti-goals:**
- nothing private ever shows to other members (physio or coaching days, full names, visit kinds);
- members are never asked to use something their plan doesn't include;
- no plan, billing or clinical data is stored.

## What members get (today)
1. **Join.** Home's Summer Survivor card shows "Join Survivor" until they join, then their progress, x of 12.
   The reward line says "Survivor reward: coming soon" until Nash decides it.
2. **Progress, x of 12.** At most one session per Melbourne day, from:
   - any attended day ahp-sync sent (any kind);
   - an away workout logged in holiday mode;
   - the date a gym mission was marked done.
   The member's own count includes physio and coaching days.
3. **This week's mission** (one unlocks each Monday, +40, honour system), on Missions:
   - **App missions** (song, recipe, story): "Post in Community" opens the post box tagged with the
     mission. Posting completes it.
   - **Gym missions:** "Mark as done". The day counts as a session.
   - **Week 4** (Recovery Room) shows the mobility routine instead to members whose plan has no recovery.
4. **Share to your story** (+10, at most once a week, honour system). Makes an AHP image of the member's
   progress on the phone. The phone's share sheet sends it to Instagram, and the member taps Done for the
   points. No photo or image is uploaded.
5. **Holiday mode** (on Missions). The member switches it on for this week; at most 2 weeks a season
   (setting, TBC). While it's on they can log an away workout (type from a short list), up to 3 a week
   (setting), one a day.
6. **Community, real.** Linked members post text (500 characters) and give high fives. Mission posts show
   the mission. Names show as nickname, or first name and initial. Members can delete their own posts.
   Photos and replies come later.
7. **Weekly leaderboard** (needed from week 2, 14 Dec). Only members who opted in (`show_on_leaderboard`).
   Ranked by public sessions that week, ties broken by mission points. Shows session counts only.

## Not today
- the reward and tee vote;
- top-3 bonus points (amounts TBC);
- teams;
- photos on posts or away workouts;
- replies;
- staff tools (hide a post, correct points, Survivor progress on the Retention board: Jimmy's dashboard
  calls admin endpoints later).

## Data (one migration, Nash approves it directly)
- **`seasons`:** dates, target, reward text, and every number as a column (session target 12,
  away per week 3, holiday weeks 2, mission points 40, share points 10). Seeded with Summer Survivor.
- **`season_missions`:** week, key, title, text, place (app or gym), points, and the
  no-recovery alternative. Seeded with the 7 missions.
- **`season_members`:** who joined, and when.
- **`holiday_weeks`:** member and week start.
- **`away_workouts`:** member, day and type; one a day.
- **`mission_completions`:** member, mission, day done, and the post it came from.
- **`share_claims`:** member and week.
- **`community_posts`:** member, text, mission (optional), created and hidden flags.
- **`high_fives`:** post and member.
- **Points:** every award goes in the append-only ledger with a unique source, so nothing can award twice:
  - `season_mission:<member>:<mission>`;
  - `story_share:<member>:<week>`.
- **Access:** members read their own rows. Community posts are readable by linked members through a
  server query that only returns the public name. Every write goes through server routes, which check the
  linked member, the dates and the caps, using a database function per action so each check and its
  award happen in one step.
- **The leaderboard** is a security-definer function that returns, for opted-in members only, the public
  name and the week's public session count: days with a public kind (gym, recovery or logged), away
  workouts, and gym-mission days.

## Approaches considered
- **A. Server routes plus one database function per action (chosen).** Every cap and points rule is checked
  in one transaction, and members can't write tables directly. It matches the linking code and the webhook.
- **B. Members write tables directly under RLS.** Less code, but caps and points would rely on triggers,
  making them harder to test and easier to get wrong.
- **C. Build the season inside ahp-sync.** It would duplicate member data there and doesn't fit the rule
  that Rewards owns points, missions, posts and seasons.

## Build order (each screen previewed by Nash before it goes live)
1. Migration plus types, applied after Nash's OK. Jimmy reviews it first.
2. Server: join, mission done, community post (completes an app mission), high five, delete own post,
   holiday mode, away workout, share claim, and the season data for Home and Missions.
3. Screens:
   - the Home card (Join, progress);
   - Missions (this week's mission, share, holiday mode);
   - Community (feed, post box, high fives).
4. The leaderboard (by 14 Dec).
