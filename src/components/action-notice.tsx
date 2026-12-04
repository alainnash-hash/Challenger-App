// What happened after a Survivor or Community action (the routes come back
// with ?survivor=<outcome>). Only known outcomes are shown; anything else is ignored.
const messages: Record<string, { text: string; tone: "good" | "info" }> = {
  joined: { text: "You’re in. Welcome to Summer Survivor!", tone: "good" },
  done: { text: "Mission done: +40 points", tone: "good" },
  workout_done: { text: "Workout done. Nice work!", tone: "good" },
  claimed: { text: "Thanks for sharing: +10 points", tone: "good" },
  posted: { text: "Posted to Community", tone: "good" },
  replied: { text: "Comment posted", tone: "good" },
  logged: { text: "Away workout logged. It counts as a session.", tone: "good" },
  on: { text: "Holiday mode is on for this week", tone: "good" },
  off: { text: "Holiday mode is off", tone: "info" },
  deleted: { text: "Post deleted", tone: "info" },
  already: { text: "Already done", tone: "info" },
  limit: { text: "You’ve reached this week’s limit", tone: "info" },
  in_use: { text: "Holiday mode stays on: you’ve logged an away workout this week", tone: "info" },
  holiday_off: { text: "Turn on holiday mode first", tone: "info" },
  not_joined: { text: "Join Survivor first", tone: "info" },
  not_running: { text: "Summer Survivor starts Monday 7 December", tone: "info" },
  not_this_week: { text: "That mission isn’t this week’s", tone: "info" },
  not_current: { text: "Your membership isn’t current, so Survivor is paused. Please see reception.", tone: "info" },
  not_linked: { text: "Link your membership first", tone: "info" },
  invalid: { text: "That didn’t look right. Please try again.", tone: "info" },
  limited: { text: "That’s a lot at once. Please wait a minute.", tone: "info" },
  unavailable: { text: "That didn’t go through. Please try again.", tone: "info" },
};

export function ActionNotice({ outcome }: { outcome?: string | string[] }) {
  const message = typeof outcome === "string" && Object.hasOwn(messages, outcome) ? messages[outcome] : undefined;
  if (!message) return null;
  return <p className="account-notice" data-tone={message.tone === "good" ? "good" : undefined} role="status">{message.text}</p>;
}
