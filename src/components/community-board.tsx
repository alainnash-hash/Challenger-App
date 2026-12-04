"use client";

import { useState } from "react";
import { Crown, Trophy } from "lucide-react";
import type { Board, BoardRow } from "@/lib/member/leaderboard.server";
import { ActionForm } from "./action-form";

const numbers = new Intl.NumberFormat("en-AU");
const day = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
const fmt = (date: string) => day.format(new Date(`${date}T00:00:00Z`));
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const place = (rank: number) => `${rank}${rank % 100 >= 11 && rank % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][rank % 10] ?? "th"}`;

// The Summer Survivor board on Community (rules v1; design from Jimmy, 4 Dec).
// The top 10 members who chose to show, plus your own place even when hidden.
// Names only, never member numbers. Everyone starts hidden.
// The main view is the season's running total (Nash, 4 Dec: "the leaderboard
// is for total running"), by sessions; "This week" is the race for the weekly
// top-3 bonus. The top 3 stand on a podium (Nash: "a podium thing for the top 3").
export function CommunityBoard({ board }: { board: Board }) {
  const [view, setView] = useState<"week" | "season">("season");
  const rows = view === "week" ? board.weekRows : board.seasonRows;
  const me = board.seasonRows.find((row) => row.me) ?? board.weekRows.find((row) => row.me);
  const label = view === "week"
    ? board.week ? `${board.week.preseason ? "Pre-season, " : ""}${fmt(board.week.start)} – ${fmt(board.week.end)}` : ""
    : "The season so far";

  return (
    <section className="board" aria-labelledby="board-heading">
      <h2 id="board-heading" className="sr-only">Leaderboard</h2>
      {board.winners && <Winners winners={board.winners} />}

      <div className="board-card">
        <div className="board-top">
          <div className="board-views" role="group" aria-label="Leaderboard view">
            <button type="button" aria-pressed={view === "season"} onClick={() => setView("season")}>Season</button>
            <button type="button" aria-pressed={view === "week"} onClick={() => setView("week")}>This week</button>
          </div>
          <p className="board-when">{label}</p>
        </div>
        {rows.length > 0 && <Rows rows={rows} />}
        {rows.filter((row) => !row.me).length === 0 && (
          <p className="board-empty">{view === "week" ? "Nobody’s on the board yet this week." : "Nobody’s on the board yet."} Your sessions put you on it.</p>
        )}
        <p className="board-note">The board counts gym and recovery days, away workouts and gym missions. The top 3 each week win bonus points.</p>
      </div>

      {!me ? <p className="board-optin"><span>Join Summer Survivor on Home to get on the board.</span></p>
        : board.optedIn ? (
          <ActionForm action="/api/community/board" className="board-optin">
            <input type="hidden" name="show" value="0" />
            <span>Everyone can see you on the board as {me.name}.</span>
            <button type="submit" className="survivor-button" data-tone="quiet">Hide me</button>
          </ActionForm>
        ) : (
          <ActionForm action="/api/community/board" className="board-optin">
            <input type="hidden" name="show" value="1" />
            <span>You’re hidden. Only you see your place{me.rank ? ` (${place(me.rank)})` : ""}. Bonus points still count for you.</span>
            <button type="submit" className="survivor-button">Show me on the board</button>
          </ActionForm>
        )}
    </section>
  );
}

function Rows({ rows }: { rows: BoardRow[] }) {
  // The first three places stand on the podium; everyone else is listed below.
  const podium = rows.filter((row) => row.rank !== null && row.rank <= 3).slice(0, 3);
  const rest = rows.filter((row) => !podium.includes(row));
  const top = rows.filter((row) => row.rank !== null && row.rank <= 10);
  const last = top.at(-1)?.rank ?? 0;
  return <>
    {podium.length > 0 && <Podium rows={podium} />}
    {rest.length > 0 && <ol className="board-list">
      {rest.map((row, index) => {
        // A gap before your own row when you're further down.
        const gap = row.me && index > 0 && (row.rank === null || row.rank > last + 1);
        return (
          <li key={`${row.rank}-${row.name}-${index}`} data-me={row.me || undefined} data-gap={gap || undefined}>
            <span className="board-rank" aria-label={row.rank ? place(row.rank) : "No place yet"}>{row.rank ?? "–"}</span>
            <span className="community-avatar" data-colour={row.me ? "lime" : undefined} aria-hidden="true">{row.initial}</span>
            <span className="board-name">{row.name}{row.me && <span className="board-you"> · You</span>}</span>
            <span className="board-sessions">{numbers.format(row.sessions)}<small> {row.sessions === 1 ? "session" : "sessions"}</small></span>
          </li>
        );
      })}
    </ol>}
  </>;
}

// Shown 2nd, 1st, 3rd from left to right, 1st standing tallest; written in
// rank order, so screen readers hear 1st first. Ties share a place and keep
// the board's order.
function Podium({ rows }: { rows: BoardRow[] }) {
  return (
    <ol className="board-podium" aria-label="Top 3">
      {rows.map((row, index) => (
        <li key={`${row.rank}-${row.name}`} data-step={index + 1} data-me={row.me || undefined} style={{ order: [1, 0, 2][index] }}>
          {index === 0 && <Crown className="board-podium-crown" size={30} aria-hidden="true" />}
          <span className="board-podium-avatar" aria-hidden="true">{row.initial}</span>
          <span className="board-podium-name">{row.name}{row.me && <span className="board-you"> · You</span>}</span>
          <span className="board-podium-sessions">{numbers.format(row.sessions)} {row.sessions === 1 ? "session" : "sessions"}</span>
          <span className="board-podium-step" aria-label={place(row.rank ?? 0)}><span>{row.rank}</span></span>
        </li>
      ))}
    </ol>
  );
}

function Winners({ winners }: { winners: NonNullable<Board["winners"]> }) {
  return (
    <section className="board-winners" aria-labelledby="board-winners-heading">
      <div className="board-winners-top">
        <h3 id="board-winners-heading"><Trophy size={18} aria-hidden="true" />Last week’s winners</h3>
        <span className="home-muted">{fmt(winners.weekStart)} – {fmt(addDays(winners.weekStart, 6))}</span>
      </div>
      <ol>
        {winners.rows.map((row, index) => (
          <li key={`${row.rank}-${index}`} data-me={row.me || undefined}>
            <span className="board-medal" data-rank={row.rank} aria-label={place(row.rank)}>{row.rank}</span>
            <span className="board-name">{row.name}{row.me && <span className="board-you"> · You</span>}</span>
            <span className="board-points">+{numbers.format(row.points)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
