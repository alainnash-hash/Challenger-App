"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Flag, RotateCw } from "lucide-react";
import { formatDuration, inWeekOne, isRow, noRetest, retestPrompt, type Exercise, type RetestInfo, type SeasonBits } from "@/lib/domain/benchmark-view";
import { benchmarksApi, failureText, type BenchmarksApi } from "@/lib/member/benchmarks-client";
import { AddExercise } from "./add-exercise";
import { AddCard, BenchmarkCard } from "./benchmark-card";
import { BenchmarkSheet } from "./benchmark-sheet";
import { openBenchmarkEvent } from "./open-benchmark";

type Season = SeasonBits & { mission?: { proof?: string; done: boolean; points: number } | null };
type Load = { status: "loading" } | { status: "error"; error: string } | { status: "ready"; exercises: Exercise[]; retest: RetestInfo };

// Benchmarks (Nash, 7 Dec): a grid of exercise cards, each with the latest number, when it was set and a little
// history line. Private by default. Week 1 of the season ties in the row; the last week asks for a retest.
// Where (Nash, 7 Dec: "transfer the custom benchmark to the account page. but the week 1 benchmark keep it there"):
//   view "row": Missions, the 1,000 m row only, with the week-1 and retest prompts, and a way to the rest.
//   view "all" (default): Account, every exercise and "Add an exercise". The prompts show only where a season is passed.
export function BenchmarksSection({ season, today, view = "all", api = benchmarksApi }: { season?: Season; today?: string; view?: "all" | "row"; api?: BenchmarksApi }) {
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // Asked for from outside (the challenge card): the row's sheet opens once the list is here.
  const [rowRequested, setRowRequested] = useState(false);

  const reload = useCallback(async () => {
    const result = await api.list();
    setLoad((current) => result.ok ? { status: "ready", exercises: result.exercises, retest: result.retest } : current.status === "ready" ? current : { status: "error", error: result.error });
  }, [api]);

  useEffect(() => {
    let live = true;
    void api.list().then((result) => {
      if (live) setLoad(result.ok ? { status: "ready", exercises: result.exercises, retest: result.retest } : { status: "error", error: result.error });
    });
    return () => { live = false; };
  }, [api]);

  const exercises = load.status === "ready" ? load.exercises : [];
  const row = exercises.find(isRow);
  const serverRetest = load.status === "ready" ? load.retest : noRetest;

  useEffect(() => {
    const ask = () => setRowRequested(true);
    window.addEventListener(openBenchmarkEvent, ask);
    return () => window.removeEventListener(openBenchmarkEvent, ask);
  }, []);
  const shownId = openId ?? (rowRequested && row ? row.id : null);
  const closeSheet = () => { setOpenId(null); setRowRequested(false); };

  const week = inWeekOne(season);
  // The challenge is still to do: week 1, running, and not done through the time form either.
  const challengeOpen = week && !(season?.mission?.proof === "time" && season.mission.done);
  const challengePoints = season?.mission?.proof === "time" ? season.mission.points : undefined;
  // The server knows the week-1 row time whether it came from a benchmark entry or the old time form.
  const hasBaseline = serverRetest.baselineSeconds !== null;
  const retest = season ? retestPrompt(serverRetest) : null;
  const open = exercises.find((exercise) => exercise.id === shownId);
  const set = exercises.filter((exercise) => exercise.entries.length > 0).length;
  const rowOnly = view === "row";
  const shown = rowOnly ? exercises.filter(isRow) : exercises;

  return (
    <section className="bm" data-view={view} aria-labelledby="bm-heading">
      <div className="bm-head">
        <div>
          <h2 id="bm-heading">{rowOnly ? "Summer benchmark" : "Benchmarks"}</h2>
          <p className="bm-muted">{rowOnly ? "Your 1,000 m row: set it in week 1, beat it in week 6. Private to you." : "Set your numbers now, then beat them after the summer. Private to you."}</p>
        </div>
        {load.status === "ready" && !rowOnly && <span className="bm-count" aria-label={`${set} of ${exercises.length} set`}>{set}<small>/{exercises.length}</small></span>}
      </div>

      {challengeOpen && row && !hasBaseline && (
        <div className="bm-callout">
          <Flag size={20} aria-hidden="true" />
          <p><strong>Week 1 challenge.</strong> Log your 1,000 m row time and the Summer Benchmark is done{challengePoints === undefined ? "" : ` (+${challengePoints})`}.</p>
          <button type="button" className="survivor-button" onClick={() => setOpenId(row.id)}>Log my row</button>
        </div>
      )}
      {retest && (
        <div className="bm-callout" data-state={retest.state}>
          <RotateCw size={20} aria-hidden="true" />
          {retest.state === "open"
            ? <p><strong>Retest your row.</strong> Beat your week-1 time of {formatDuration(retest.baselineSeconds)} for +{retest.points}.</p>
            : <p><strong>You beat your week-1 row.</strong> Beat Your Benchmark is done (+{retest.points}). Your week-1 time was {formatDuration(retest.baselineSeconds)}.</p>}
          {retest.state === "open" && row && <button type="button" className="survivor-button" onClick={() => setOpenId(row.id)}>Retest now</button>}
        </div>
      )}

      {load.status === "loading" && <ul className="bm-grid-cards" aria-busy="true" aria-label="Loading your benchmarks">
        {Array.from({ length: rowOnly ? 1 : 4 }, (_, index) => <li key={index} className="bm-skeleton" aria-hidden="true" />)}
      </ul>}
      {load.status === "error" && (
        <div className="bm-error-card" role="alert">
          <p>{failureText(load.error, "load")}</p>
          <button type="button" className="survivor-button" data-tone="quiet" onClick={() => { setLoad({ status: "loading" }); void reload(); }}>Try again</button>
        </div>
      )}
      {load.status === "ready" && <ul className="bm-grid-cards">
        {shown.map((exercise) => (
          <li key={exercise.id}>
            <BenchmarkCard exercise={exercise} today={today}
              tag={challengeOpen && isRow(exercise) && !hasBaseline ? (challengePoints === undefined ? "Week 1" : `Week 1 +${challengePoints}`) : retest?.state === "open" && isRow(exercise) ? `Retest +${retest.points}` : undefined}
              onOpen={() => setOpenId(exercise.id)} />
          </li>
        ))}
        {!rowOnly && <li><AddCard onOpen={() => setAdding(true)} /></li>}
      </ul>}
      {rowOnly && <Link className="bm-more" href="/account#bm-heading" prefetch={false}>Your other benchmarks are in your account</Link>}

      {open && (
        <BenchmarkSheet exercise={open} today={today} api={api} challengePoints={challengePoints}
          weekOne={challengeOpen && !hasBaseline && isRow(open)} onClose={closeSheet} onChanged={reload} />
      )}
      {adding && (
        <AddExercise existing={exercises} api={api} onClose={() => setAdding(false)}
          onAdded={(exercise) => { setAdding(false); setLoad((current) => current.status === "ready" ? { ...current, exercises: [...current.exercises, exercise] } : current); setOpenId(exercise.id); void reload(); }} />
      )}
    </section>
  );
}
