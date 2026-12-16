"use client";

import { Crown, Trophy } from "lucide-react";
import type { Board, BoardRow } from "@/lib/member/leaderboard.server";
import { Face } from "./face";
import { ActionForm } from "./action-form";

const numbers = new Intl.NumberFormat("en-AU");
const day = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", timeZone: "UTC" });
const fmt = (date: string) => day.format(new Date(`${date}T00:00:00Z`));
const weekday = new Intl.DateTimeFormat("en-AU", { weekday: "short", timeZone: "UTC" });
// "Mon 7 Dec", from the season's own first day (it was written in by hand; QA, 11 Dec).
const fmtDay = (date: string) => `${weekday.format(new Date(`${date}T00:00:00Z`))} ${fmt(date)}`;
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const place = (rank: number) => `${rank}${rank % 100 >= 11 && rank % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][rank % 10] ?? "th"}`;

// The Summer Survivor board on Community (rules v1; design from Jimmy, 4 Dec).
// The top 10 members who chose to show, plus your own place even when hidden.
// Names only, never member numbers. Joining puts a member on it unless they untick it; they can hide here.
// The season's running total first (Nash, 4 Dec: "the leaderboard is for
// total running"), then this week, the race for the weekly top-3 bonus. Both
// on one page, no switch (Nash: "just for the season and this week we should
// see the top 3 podium and then the list"). Only the season has the podium; this
// week is a plain ranked list (Nash, 7 Dec: "just a list ... the overall points
// only has the podium").
export function CommunityBoard({ board }: { board: Board }) {
  const me = board.seasonRows.find((row) => row.me) ?? board.weekRows.find((row) => row.me);
  const seasonStarted = !board.week?.preseason;

  return (
    <section className="board" aria-labelledby="board-heading">
      <h2 id="board-heading" className="sr-only">Leaderboard</h2>
      {board.winners && <Winners winners={board.winners} />}

      <Standings id="board-season" title="Season" when={seasonStarted ? `${fmt(board.season.startsOn)} – ${fmt(board.season.endsOn)}` : `Starts ${fmt(board.season.startsOn)}`}
        podium rows={board.seasonRows} empty={seasonStarted ? "Nobody’s on the board yet." : `The season count starts ${fmtDay(board.season.startsOn)}.`} note={board.season.prize ?? undefined} />
      {board.week && (
        <Standings id="board-week" title={board.week.preseason ? "Pre-season practice" : "This week"} when={`${fmt(board.week.start)} – ${fmt(board.week.end)}`}
          rows={board.weekRows} empty="Nobody’s trained yet this week."
          note={board.week.preseason ? "Practice only: no bonus points this week." : "The top 3 this week win bonus points."} />
      )}
      {/* Public points only (Evan's season): private bonuses and clinic visits never reach the board. */}
      <p className="board-note">PT and coach workouts count here. Check-ups are just for you.</p>

      {board.coach ? <p className="board-optin"><span>Staff don’t rank on the board. Your points still count for you.</span></p>
        : !me ? <p className="board-optin"><span>Join Summer Survivor on Home to get on the board.</span></p>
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

function Standings({ id, title, when, rows, empty, note, podium = false }: { id: string; title: string; when: string; rows: BoardRow[]; empty: string; note?: string; podium?: boolean }) {
  const nobody = rows.filter((row) => row.points > 0 || !row.me).length === 0;
  return (
    <section className="board-card" aria-labelledby={id}>
      <div className="board-top">
        <h3 id={id} className="board-title">{title}</h3>
        <p className="board-when">{when}</p>
      </div>
      <Rows rows={rows} podium={podium} />
      {nobody && <p className="board-empty">{empty} Your points put you on it.</p>}
      {note && <p className="board-note">{note}</p>}
    </section>
  );
}

function Rows({ rows, podium: withPodium }: { rows: BoardRow[]; podium: boolean }) {
  // With a podium, the first three places stand on it and everyone else is listed below.
  const podium = withPodium ? rows.filter((row) => row.rank !== null && row.rank <= 3).slice(0, 3) : [];
  const rest = rows.filter((row) => !podium.includes(row));
  const top = rows.filter((row) => row.rank !== null && row.rank <= 10);
  const last = top.at(-1)?.rank ?? 0;
  // Past the top 10: a break before the first row further down. "Near you" when your neighbours are there too
  // (Nash, 15 Dec), the plain dots when it's only your own row.
  const breakAt = rest.findIndex((row, index) => index > 0 && (row.rank === null || row.rank > last + 1));
  const neighbours = breakAt >= 0 && rest.slice(breakAt).some((row) => !row.me);
  // How far behind the nearest member above with more points you are.
  const meIndex = rows.findIndex((row) => row.me);
  const ahead = meIndex > 0 ? rows.slice(0, meIndex).reverse().find((row) => row.points > rows[meIndex]!.points) : undefined;
  const behind = ahead ? ahead.points - rows[meIndex]!.points : 0;
  return <>
    {withPodium && <Podium rows={podium} />}
    {rest.length > 0 && <ol className="board-list">
      {rest.map((row, index) => {
        const gap = index === breakAt ? (neighbours ? "near" : "dots") : undefined;
        return (
          <li key={`${row.rank}-${row.name}-${index}`} data-me={row.me || undefined} data-gap={gap}>
            <span className="board-rank" aria-label={row.rank ? place(row.rank) : "No place yet"}>{row.rank ?? "–"}</span>
            <Face className="community-avatar" colour={row.me ? "lime" : undefined} initial={row.initial} src={row.avatar} />
            <span className="board-name">{row.name}{row.me && <span className="board-you"> · You</span>}</span>
            <span className="board-sessions">{numbers.format(row.points)}<small> {row.points === 1 ? "point" : "points"}</small></span>
          </li>
        );
      })}
    </ol>}
    {ahead && <p className="board-chase">{numbers.format(behind)} {behind === 1 ? "point" : "points"} behind {ahead.name}.</p>}
  </>;
}

// Shown 2nd, 1st, 3rd from left to right, 1st standing tallest; written in
// rank order, so screen readers hear 1st first. Ties share a place and keep
// the board's order.
function Podium({ rows }: { rows: BoardRow[] }) {
  return (
    <ol className="board-podium" aria-label="Top 3">
      {[0, 1, 2].map((index) => {
        const row = rows[index];
        // An empty step until someone takes the place.
        if (!row) return (
          <li key={`open-${index}`} data-step={index + 1} data-open style={{ order: [1, 0, 2][index] }} aria-label={`${place(index + 1)}: open`}>
            <span className="board-podium-avatar" aria-hidden="true">?</span>
            <span className="board-podium-name" aria-hidden="true">Open</span>
            <span className="board-podium-step" aria-hidden="true"><span>{index + 1}</span></span>
          </li>
        );
        return (
          <li key={`${row.rank}-${row.name}`} data-step={index + 1} data-me={row.me || undefined} style={{ order: [1, 0, 2][index] }}>
            {index === 0 && <Crown className="board-podium-crown" size={30} aria-hidden="true" />}
            <Face className="board-podium-avatar" initial={row.initial} src={row.avatar} />
            <span className="board-podium-name">{row.name}{row.me && <span className="board-you"> · You</span>}</span>
            <span className="board-podium-sessions">{numbers.format(row.points)} {row.points === 1 ? "point" : "points"}</span>
            <span className="board-podium-step" aria-label={place(row.rank ?? 0)}><span>{row.rank}</span></span>
          </li>
        );
      })}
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
