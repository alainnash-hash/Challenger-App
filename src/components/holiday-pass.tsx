"use client";

import { useRef, useState, type PointerEvent } from "react";
import { flushSync } from "react-dom";
import { Check, Dumbbell, Palmtree, Plane } from "lucide-react";
import type { HomeDashboardData } from "@/lib/domain/home";
import { ActionForm } from "./action-form";
import { HolidayThemeSync, reducedMotion, revealHolidayTheme } from "./holiday-theme";

type Holiday = NonNullable<NonNullable<HomeDashboardData["season"]>["holiday"]>;
const day = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const fmt = (date?: string) => (date ? day.format(new Date(`${date}T00:00:00Z`)) : "");
const workouts = [["run", "Run"], ["walk", "Walk"], ["swim", "Swim"], ["ride", "Ride"], ["home", "Home workout"], ["other", "Something else"]] as const;

// Holiday mode, on Home under the season card (Nash, 4 Dec: "it changes
// settings"). Slide to go on holiday: the card flips over to a boarding pass
// for the week and the app turns light, growing out from the card, with no
// page reload. "Back to the gym" flips it back. Rules are the server's (3 away
// workouts a week, 2 holiday weeks a season; gym missions and coach workouts
// pause while on). The sliders are real switches: tap, Enter or Space work too.
export function HolidayPass({ holiday }: { holiday: Holiday }) {
  const card = useRef<HTMLDivElement>(null);
  // Shown at once when slid; the server's answer then confirms or flips it back.
  const [on, setOn] = useState(holiday.on);
  const [seen, setSeen] = useState(holiday.on);
  if (seen !== holiday.on) { setSeen(holiday.on); setOn(holiday.on); }

  function flipTo(next: boolean) {
    const node = card.current;
    const until = next ? holiday.to ?? null : null;
    if (!node || reducedMotion() || typeof node.animate !== "function") {
      revealHolidayTheme(node, until, () => flushSync(() => setOn(next)));
      return;
    }
    const out = node.animate([{ transform: "perspective(1000px) rotateY(0deg)" }, { transform: "perspective(1000px) rotateY(90deg)" }],
      { duration: 220, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" });
    out.finished.then(() => revealHolidayTheme(node, until, () => {
      flushSync(() => setOn(next));
      node.animate([{ transform: "perspective(1000px) rotateY(-90deg)" }, { transform: "perspective(1000px) rotateY(0deg)" }],
        { duration: 520, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" });
      out.cancel();
    })).catch(() => { flushSync(() => setOn(next)); });
  }
  const left = Math.max(holiday.weeksMax - holiday.weeksUsed, 0);
  return (
    <div ref={card} className="holiday-card">
      <HolidayThemeSync until={holiday.on ? holiday.to ?? null : null} />
      {!on ? (
        <section className="holiday-off" aria-labelledby="holiday-heading">
          <div className="holiday-off-top">
            <h3 id="holiday-heading"><Palmtree size={18} aria-hidden="true" />Holiday mode</h3>
            <span className="missions-muted">{left} of {holiday.weeksMax} weeks left</span>
          </div>
          <p className="missions-muted">Away this week? Go on holiday and log up to {holiday.awayMax} away workouts. Each one counts as a session. Gym missions and coach workouts pause until you’re back.</p>
          {/* Away workouts this week while off: the week was ended early, so it can come back on. */}
          {left > 0 || holiday.awayThisWeek > 0
            ? <SlideSwitch on={false} label="Slide to go on holiday" onFlip={flipTo} />
            : <p className="missions-muted">You’ve used your holiday weeks this season.</p>}
        </section>
      ) : <Pass holiday={holiday} onFlip={flipTo} />}
    </div>
  );
}

function Pass({ holiday, onFlip }: { holiday: Holiday; onFlip: (next: boolean) => void }) {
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
            <ActionForm className="holiday-pass-log" action="/api/survivor/away">
              <label htmlFor="survivor-workout">Today’s workout</label>
              <div>
                <select id="survivor-workout" name="workout" defaultValue="run">
                  {workouts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <button type="submit">Log it</button>
              </div>
            </ActionForm>
          ) : <p className="holiday-pass-note">All {holiday.awayMax} away workouts logged this week.</p>}
        <div className="holiday-pass-back">
          <SlideSwitch on label="Back to the gym" compact onFlip={onFlip} />
          {holiday.awayThisWeek > 0 && <p>Your away workouts still count. This week stays one of your holiday weeks.</p>}
        </div>
      </div>
    </section>
  );
}

// A switch you can slide. Released past 85% of the way, or tapped, it submits
// the form; dragged less, it springs back. The compact one is tap only.
// onFlip turns the card at once; refused (a limit, offline…), it turns back
// and the notice says why.
function SlideSwitch({ on, label, compact = false, onFlip }: {
  on: boolean; label: string; compact?: boolean; onFlip: (next: boolean) => void;
}) {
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
    <ActionForm ref={form} action="/api/survivor/holiday" className="holiday-switch-form" quiet={["on", "off"]}
      onStart={() => onFlip(!on)} onDone={(outcome) => { if (outcome !== (on ? "off" : "on")) onFlip(on); }}>
      <input type="hidden" name="on" value={on ? "0" : "1"} />
      <button ref={track} type="submit" role="switch" aria-checked={on} aria-label={on ? "Holiday mode, on. Turn off" : "Holiday mode, off. Turn on"}
        className="holiday-switch" data-compact={compact || undefined} data-on={on || undefined}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; setOffset(0); }}
        onClick={(event) => { if (dragged.current) { event.preventDefault(); dragged.current = false; } }}>
        <span className="holiday-switch-label" aria-hidden="true">{label}</span>
        <span className="holiday-switch-thumb" aria-hidden="true" style={offset ? { transform: `translateX(${offset}px)`, transition: "none" } : undefined}>
          {on ? <Dumbbell size={18} /> : <Plane size={18} />}
        </span>
      </button>
    </ActionForm>
  );
}
