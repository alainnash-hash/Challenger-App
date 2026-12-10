"use client";

import { useCallback, useState, useSyncExternalStore } from "react";
import { joinPromptEligible, shouldAskToJoin, snoozeJoinPrompt } from "@/lib/domain/join-prompt";
import { goalText } from "@/lib/domain/season-goal";
import { ActionForm } from "./action-form";
import { BoardOptIn } from "./board-opt-in";
import { Sheet } from "./sheet";

type Season = { name: string; sessions: number; target: number; targetPoints?: number; reward: string | null; joined: boolean; lapsed?: boolean; coach?: boolean; endsOn?: string };
// Nothing outside this component changes the answer while it is open; "Not now" and Join close it themselves.
const noChanges = () => () => {};
const askNothing = () => false;
// The gym's calendar day, to tell whether the season is over.
const gymDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Australia/Melbourne", year: "numeric", month: "2-digit", day: "2-digit" });

// Home asks a linked member who hasn't joined the season (Nash, 10 Dec via Jimmy). Join now uses the season card's
// own join action, so "You're in. Welcome to Summer Survivor!" follows; any other way of closing is "Not now".
export function JoinPrompt({ season }: { season: Season }) {
  const [closed, setClosed] = useState(false);
  const [failed, setFailed] = useState(false);
  const { joined, lapsed, coach, endsOn } = season;
  // Asked of the phone once the page is on screen (its storage isn't readable on the server, which shows nothing).
  const ask = useSyncExternalStore(noChanges, useCallback(() => {
    const now = Date.now();
    return joinPromptEligible({ joined, lapsed, coach, endsOn }, gymDay.format(now)) && shouldAskToJoin(now);
  }, [joined, lapsed, coach, endsOn]), askNothing);
  if (!ask || closed) return null;

  const notNow = () => { snoozeJoinPrompt(Date.now()); setClosed(true); };
  return (
    <Sheet title={`Join ${season.name}`} onClose={notNow}>
      <div className="join-prompt">
        <p>{goalText(season)} by the end of the season. Visits, away workouts and gym missions all count.</p>
        <p className="join-prompt-reward">{season.reward === null ? "Survivor reward: coming soon" : `Finish for your ${season.reward}`}</p>
        {failed && <p role="alert" className="join-prompt-error">We couldn’t join you just now. Please try again.</p>}
        <ActionForm action="/api/survivor/join" quiet={["unavailable", "not_running", "not_linked", "not_current"]}
          onStart={() => setFailed(false)}
          onDone={(outcome) => (outcome === "joined" || outcome === "already" ? setClosed(true) : setFailed(true))}>
          <BoardOptIn />
          <button type="submit" className="join-prompt-join">Join now</button>
        </ActionForm>
        <button type="button" className="join-prompt-later" onClick={notNow}>Not now</button>
      </div>
    </Sheet>
  );
}
