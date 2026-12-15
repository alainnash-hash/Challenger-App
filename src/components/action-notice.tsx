"use client";

import { useEffect, useState } from "react";
import { actionEvent, type ActionDetail } from "./action-form";

// What happened after a Survivor or Community action. A plain form comes back
// with ?survivor=<outcome> and the note shows at the top; an action done in the
// background (ActionForm) shows it as a toast above the tabs for a few seconds.
// Only known outcomes are shown; anything else is ignored.
const messages: Record<string, { text: string; tone: "good" | "info" }> = {
  joined: { text: "You’re in. Welcome to Summer Survivor!", tone: "good" },
  done: { text: "Mission done: +40 points", tone: "good" },
  workout_done: { text: "Workout done. Nice work!", tone: "good" },
  // Evan's weekly challenges.
  challenge_done: { text: "Challenge done. Nice work!", tone: "good" },
  needs_scan: { text: "No gym scan yet today. Scan in at the gym, or if you just did, try again in 15 minutes.", tone: "info" },
  staff_only: { text: "Staff tick this one off for you.", tone: "info" },
  not_challenge: { text: "That isn’t a challenge", tone: "info" },
  claimed: { text: "Thanks for sharing: +10 points", tone: "good" },
  posted: { text: "Posted to Community", tone: "good" },
  replied: { text: "Comment posted", tone: "good" },
  photo_held: { text: "Posted. Your photo is waiting for staff.", tone: "info" },
  photo_removed: { text: "Photo removed", tone: "info" },
  logged: { text: "Away workout logged. It counts as a session.", tone: "good" },
  // The timed away workout (20 minutes to count).
  started: { text: "Workout started. Finish once you’re done (20 minutes or more counts).", tone: "good" },
  already_started: { text: "Your workout is already running", tone: "info" },
  too_short: { text: "Keep going: it counts once you pass 20 minutes.", tone: "info" },
  expired: { text: "That workout ran over 4 hours, so it stopped. Start a new one.", tone: "info" },
  not_started: { text: "Start a workout first", tone: "info" },
  cancelled: { text: "Workout cancelled", tone: "info" },
  on: { text: "Holiday mode is on for this week", tone: "good" },
  off: { text: "Holiday mode is off", tone: "info" },
  deleted: { text: "Post deleted", tone: "info" },
  already: { text: "Already done", tone: "info" },
  limit: { text: "You’ve reached this week’s limit", tone: "info" },
  in_use: { text: "Holiday mode stays on: you’ve logged an away workout this week", tone: "info" },
  holiday_off: { text: "Turn on holiday mode first", tone: "info" },
  on_holiday: { text: "You’re in holiday mode. Switch it off on Home to log gym missions and workouts.", tone: "info" },
  board_on: { text: "You’re on the board", tone: "good" },
  referred: { text: "Friend added. Let Evan or the front desk know when they come in.", tone: "good" },
  referral_limit: { text: "You have 10 friends waiting to come in. Ask at the desk to tidy your list.", tone: "info" },
  board_off: { text: "You’re hidden from the board", tone: "info" },
  not_joined: { text: "Join Survivor first", tone: "info" },
  not_running: { text: "Summer Survivor starts Monday 7 December", tone: "info" },
  not_this_week: { text: "That mission isn’t this week’s", tone: "info" },
  not_current: { text: "Your membership isn’t current, so Survivor is paused. Please see reception.", tone: "info" },
  not_linked: { text: "Link your membership first", tone: "info" },
  invalid: { text: "That didn’t look right. Please try again.", tone: "info" },
  limited: { text: "That’s a lot at once. Please wait a minute.", tone: "info" },
  unavailable: { text: "That didn’t go through. Please try again.", tone: "info" },
};

const known = (outcome: unknown) => (typeof outcome === "string" && Object.hasOwn(messages, outcome) ? messages[outcome] : undefined);

export function ActionNotice({ outcome }: { outcome?: string | string[] }) {
  const message = known(outcome);
  return <>
    {message && <p className="account-notice" data-tone={message.tone === "good" ? "good" : undefined} role="status">{message.text}</p>}
    <LiveNotice />
  </>;
}

// Always in the page, so screen readers hear it when its text changes.
function LiveNotice() {
  const [live, setLive] = useState<{ key: number; text: string; tone: "good" | "info" } | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const show = (event: Event) => {
      const message = known((event as CustomEvent<ActionDetail>).detail?.outcome);
      if (!message) return;
      clearTimeout(timer);
      setLive({ key: Date.now(), ...message });
      // Quick (Nash, 4 Dec: "stays too long, should just be quick").
      timer = setTimeout(() => setLive(null), 2200);
    };
    window.addEventListener(actionEvent, show);
    return () => { window.removeEventListener(actionEvent, show); clearTimeout(timer); };
  }, []);
  return (
    <div className="action-toast-region" role="status" aria-live="polite">
      {live && <p key={live.key} className="account-notice action-toast" data-tone={live.tone === "good" ? "good" : undefined}>{live.text}</p>}
    </div>
  );
}
