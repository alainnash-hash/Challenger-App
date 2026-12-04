"use client";

import { useState } from "react";
import { joinLabels, shortDate, weekdayNames, type ProfileDay } from "@/lib/domain/profile";

const letters = ["M", "T", "W", "T", "F", "S", "S"];

function describe(day: ProfileDay): string {
  const name = `${weekdayNames[day.weekday]} ${shortDate(day.date)}`;
  if (day.labels.length > 0) return `${name}: ${joinLabels(day.labels)}`;
  return `${name}: ${day.future ? "still to come" : day.today ? "nothing yet" : "rest day"}`;
}

// "Training log": Monday to Sunday of this week, a bubble a day. The bigger the
// bubble, the more the day held (more kinds of activity). Tap a day to read it.
export function TrainingLog({ log }: { log: ProfileDay[] }) {
  const [picked, setPicked] = useState(() => log.find((day) => day.today)?.date ?? log[0]?.date);
  const chosen = log.find((day) => day.date === picked) ?? log[0];
  const busy = log.filter((day) => day.labels.length > 0).length;
  return (
    <section className="home-card you-log" aria-labelledby="you-log-heading">
      <div className="you-card-top">
        <h2 id="you-log-heading">Training log</h2>
        <p className="home-muted">This week</p>
      </div>
      <ul className="you-bubbles">
        {log.map((day) => (
          <li key={day.date}>
            <button type="button" className="you-bubble-button" aria-pressed={day.date === chosen?.date} aria-label={describe(day)} onClick={() => setPicked(day.date)}
              data-today={day.today || undefined} data-future={day.future || undefined}>
              <span className="you-bubble-stage"><span className="you-bubble" data-level={day.level} /></span>
              <span className="you-bubble-day" aria-hidden="true">{letters[day.weekday]}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="you-log-detail" role="status">{chosen ? describe(chosen) : ""}</p>
      {busy === 0 && <p className="home-muted you-empty">Your sessions this week will show here.</p>}
    </section>
  );
}
