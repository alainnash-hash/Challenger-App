"use client";

import { useRef, useState, type PointerEvent } from "react";
import { Check, Palmtree, Plane } from "lucide-react";
import type { HomeDashboardData } from "@/lib/domain/home";

type Holiday = NonNullable<NonNullable<HomeDashboardData["season"]>["holiday"]>;
const day = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const fmt = (date?: string) => (date ? day.format(new Date(`${date}T00:00:00Z`)) : "");
const workouts = [["run", "Run"], ["walk", "Walk"], ["swim", "Swim"], ["ride", "Ride"], ["home", "Home workout"], ["other", "Something else"]] as const;

// Holiday mode (Nash, 4 Dec): slide to go on holiday, and the card becomes a
// boarding pass for the week, with a stamp for each away workout. The slider
// is a real switch underneath: a tap, Enter or Space toggles it too, so it
// works for keyboards and screen readers. Rules are the server's (3 a week,
// 2 weeks a season); turning off only while no away workout is logged.
export function HolidayPass({ holiday }: { holiday: Holiday }) {
  const left = Math.max(holiday.weeksMax - holiday.weeksUsed, 0);
  if (!holiday.on) {
    return (
      <section className="holiday-off" aria-labelledby="holiday-heading">
        <div className="holiday-off-top">
          <h3 id="holiday-heading"><Palmtree size={18} aria-hidden="true" />Holiday mode</h3>
          <span className="missions-muted">{left} of {holiday.weeksMax} weeks left</span>
        </div>
        <p className="missions-muted">Away this week? Go on holiday and log up to {holiday.awayMax} away workouts. Each one counts as a session.</p>
        {left > 0 ? <SlideSwitch on={false} label="Slide to go on holiday" /> : <p className="missions-muted">You’ve used your holiday weeks this season.</p>}
      </section>
    );
  }

  const stamps = Array.from({ length: holiday.awayMax }, (_, index) => index < holiday.awayThisWeek);
  return (
    <section className="holiday-pass" aria-labelledby="holiday-heading">
      <div className="holiday-pass-top">
        <p className="holiday-pass-kicker">Holiday pass</p>
        <h3 id="holiday-heading" className="holiday-pass-route">
          <span>AHP<small>Gym</small></span>
          <Plane size={22} aria-hidden="true" />
          <span>AWAY<small>Anywhere</small></span>
        </h3>
        <p className="holiday-pass-dates"><span className="sr-only">This week, </span>{fmt(holiday.from)} – {fmt(holiday.to)}</p>
      </div>
      <div className="holiday-pass-tear" aria-hidden="true" />
      <div className="holiday-pass-stub">
        <div className="holiday-pass-stamps" role="img" aria-label={`${holiday.awayThisWeek} of ${holiday.awayMax} away workouts this week`}>
          {stamps.map((done, index) => <span key={index} data-done={done || undefined}>{done ? <Check size={16} aria-hidden="true" /> : index + 1}</span>)}
        </div>
        {holiday.loggedToday ? <p className="holiday-pass-note">Today’s away workout is logged.</p>
          : holiday.awayThisWeek < holiday.awayMax ? (
            <form className="holiday-pass-log" method="post" action="/api/survivor/away">
              <label htmlFor="survivor-workout">Today’s workout</label>
              <div>
                <select id="survivor-workout" name="workout" defaultValue="run">
                  {workouts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <button type="submit">Log it</button>
              </div>
            </form>
          ) : <p className="holiday-pass-note">All {holiday.awayMax} away workouts logged this week.</p>}
        {holiday.awayThisWeek === 0 && <SlideSwitch on label="Holiday mode" compact />}
      </div>
    </section>
  );
}

// A switch you can slide. Released past 85% of the way, or tapped, it submits
// the form; dragged less, it springs back.
function SlideSwitch({ on, label, compact = false }: { on: boolean; label: string; compact?: boolean }) {
  const form = useRef<HTMLFormElement>(null);
  const track = useRef<HTMLButtonElement>(null);
  const [offset, setOffset] = useState(0);
  const drag = useRef<{ start: number; max: number; moved: boolean } | null>(null);
  // A drag ends in a click too; that click must not toggle again.
  const dragged = useRef(false);

  function down(event: PointerEvent<HTMLButtonElement>) {
    if (compact || !track.current) return;
    const max = track.current.clientWidth - 52;
    drag.current = { start: event.clientX, max, moved: false };
    track.current.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    if (!drag.current) return;
    const distance = Math.min(Math.max(event.clientX - drag.current.start, 0), drag.current.max);
    if (distance > 4) drag.current.moved = true;
    setOffset(distance);
  }
  function up() {
    const current = drag.current;
    drag.current = null;
    if (!current) return;
    dragged.current = current.moved;
    if (current.moved && offset >= current.max * 0.85) form.current?.requestSubmit();
    else setOffset(0);
  }

  return (
    <form ref={form} method="post" action="/api/survivor/holiday" className="holiday-switch-form">
      <input type="hidden" name="on" value={on ? "0" : "1"} />
      <button ref={track} type="submit" role="switch" aria-checked={on} aria-label={on ? "Holiday mode, on. Turn off" : "Holiday mode, off. Turn on"}
        className="holiday-switch" data-compact={compact || undefined} data-on={on || undefined}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; setOffset(0); }}
        onClick={(event) => { if (dragged.current) { event.preventDefault(); dragged.current = false; } }}>
        <span className="holiday-switch-label" aria-hidden="true">{label}</span>
        <span className="holiday-switch-thumb" aria-hidden="true" style={offset ? { transform: `translateX(${offset}px)`, transition: "none" } : undefined}>
          {on ? <Check size={18} /> : <Plane size={18} />}
        </span>
      </button>
    </form>
  );
}
