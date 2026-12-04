"use client";

import { useMemo, useRef, useState, type CSSProperties } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { addMonths, monthGrid, monthLabel, monthOf, trainedInMonth, type ProfileData } from "@/lib/domain/profile";

const weekdayLetters = ["M", "T", "W", "T", "F", "S", "S"];
const weekdayNames = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const dayFormat = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", timeZone: "UTC" });
const SWIPE = 48;

// "Streak calendar": a month at a time, a dot under every day trained (check-ins
// and away workouts). Arrows or a swipe move between months, from the member's
// first month to this one. Holiday weeks are tinted.
export function StreakCalendar({ trained, today, holidayWeeks, firstDate }: Pick<ProfileData, "trained" | "today" | "holidayWeeks" | "firstDate">) {
  const current = monthOf(today);
  const earliest = firstDate ? monthOf(firstDate) : current;
  const [month, setMonth] = useState(current);
  const [from, setFrom] = useState(0);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const trainedSet = useMemo(() => new Set(trained), [trained]);
  const holidaySet = useMemo(() => new Set(holidayWeeks), [holidayWeeks]);
  const rows = monthGrid(month, trainedSet, today, holidaySet);
  const count = trainedInMonth(month, trainedSet);
  const canBack = month > earliest;
  const canForward = month < current;

  const go = (step: -1 | 1) => {
    if (step === -1 ? !canBack : !canForward) return;
    setFrom(step * 28);
    setMonth(addMonths(month, step));
  };

  return (
    <section className="home-card you-calendar" aria-labelledby="you-calendar-heading">
      <div className="you-calendar-top">
        <button type="button" className="you-arrow" onClick={() => go(-1)} disabled={!canBack} aria-label="Previous month"><ChevronLeft size={20} aria-hidden="true" /></button>
        <div className="you-calendar-title">
          <h2 id="you-calendar-heading" aria-live="polite">{monthLabel(month)}</h2>
          <p className="home-muted">{count === 0 ? "No training days" : count === 1 ? "1 training day" : `${count} training days`}</p>
        </div>
        <button type="button" className="you-arrow" onClick={() => go(1)} disabled={!canForward} aria-label="Next month"><ChevronRight size={20} aria-hidden="true" /></button>
      </div>
      <div className="you-month" key={month} style={{ "--panel-from": `${from}px` } as CSSProperties}
        onTouchStart={(event) => { const point = event.touches[0]; touch.current = point ? { x: point.clientX, y: point.clientY } : null; }}
        onTouchEnd={(event) => {
          const start = touch.current; const point = event.changedTouches[0];
          touch.current = null;
          if (!start || !point) return;
          const dx = point.clientX - start.x;
          // A sideways swipe, not a scroll.
          if (Math.abs(dx) >= SWIPE && Math.abs(dx) > Math.abs(point.clientY - start.y) * 1.5) go(dx > 0 ? -1 : 1);
        }}>
        <table>
          <thead>
            <tr>{weekdayLetters.map((letter, index) => <th key={index} scope="col"><span aria-hidden="true">{letter}</span><span className="sr-only">{weekdayNames[index]}</span></th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row[0]!.date}>
                {row.map((cell) => (
                  <td key={cell.date} data-outside={!cell.inMonth || undefined} data-today={cell.today || undefined} data-holiday={cell.holiday || undefined} data-future={cell.future || undefined}>
                    <span className="you-day" aria-hidden="true">{cell.day}</span>
                    <span className="you-dot" data-on={cell.trained || undefined} aria-hidden="true" />
                    <span className="sr-only">{`${dayFormat.format(new Date(`${cell.date}T00:00:00Z`))}${cell.trained ? ", trained" : ""}${cell.today ? ", today" : ""}${cell.holiday ? ", holiday week" : ""}`}</span>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {trained.length === 0 && <p className="home-muted you-empty">A dot appears under every day you train.</p>}
    </section>
  );
}
