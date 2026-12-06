"use client";

import { useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { flushSync } from "react-dom";
import { Check, Dumbbell, Palmtree, Plane } from "lucide-react";
import type { HomeDashboardData } from "@/lib/domain/home";
import { ActionForm } from "./action-form";
import { HolidayThemeSync, reducedMotion, revealHolidayTheme } from "./holiday-theme";

type Holiday = NonNullable<NonNullable<HomeDashboardData["season"]>["holiday"]>;
const day = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
const fmt = (date?: string) => (date ? day.format(new Date(`${date}T00:00:00Z`)) : "");
// "1 away workout", "3 away workouts".
const awayWorkouts = (n: number) => `${n} away workout${n === 1 ? "" : "s"}`;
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

  // The card flips while the light grows (both at once, so nothing waits).
  function flipTo(next: boolean) {
    const node = card.current;
    revealHolidayTheme(node, next ? holiday.to ?? null : null);
    if (!node || reducedMotion() || typeof node.animate !== "function") { setOn(next); return; }
    const out = node.animate([{ transform: "perspective(1000px) rotateY(0deg)" }, { transform: "perspective(1000px) rotateY(90deg)" }],
      { duration: 160, easing: "cubic-bezier(0.4, 0, 1, 1)", fill: "forwards" });
    out.finished.then(() => {
      flushSync(() => setOn(next));
      node.animate([{ transform: "perspective(1000px) rotateY(-90deg)" }, { transform: "perspective(1000px) rotateY(0deg)" }],
        { duration: 420, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" });
      out.cancel();
    }).catch(() => setOn(next));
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
          <p className="missions-muted">Away this week? Go on holiday and log up to {awayWorkouts(holiday.awayMax)}. Each one counts as a session. Gym missions and coach workouts pause until you’re back.</p>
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
        <div className="holiday-pass-stamps" role="img" aria-label={`${holiday.awayThisWeek} of ${awayWorkouts(holiday.awayMax)} this week`}>
          {stamps.map((done, index) => <span key={index} data-done={done || undefined}>{done ? <Check size={16} aria-hidden="true" /> : index + 1}</span>)}
        </div>
        {holiday.loggedToday ? <p className="holiday-pass-note">Today’s away workout is logged.</p>
          : holiday.running ? <WorkoutTimer running={holiday.running} />
          : holiday.awayThisWeek < holiday.awayMax ? (
            <ActionForm className="holiday-pass-log" action="/api/survivor/workout-start">
              <label htmlFor="survivor-workout">Today’s workout</label>
              <div>
                <select id="survivor-workout" name="workout" defaultValue="run">
                  {workouts.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
                <button type="submit">Start workout</button>
              </div>
              <p className="holiday-pass-hint">It counts once you’ve kept going for 20 minutes.</p>
            </ActionForm>
          ) : <p className="holiday-pass-note">{holiday.awayMax === 1 ? "Your away workout is logged this week." : `All ${awayWorkouts(holiday.awayMax)} logged this week.`}</p>}
        <div className="holiday-pass-back">
          <SlideSwitch on label="Slide back to the gym" onFlip={onFlip} />
          {holiday.awayThisWeek > 0 && <p>Your away workouts still count. This week stays one of your holiday weeks.</p>}
        </div>
      </div>
    </section>
  );
}

// A timed away workout (Nash, 4 Dec: "a start workout and timer. it wont count
// if its just seconds"). The clock starts from the server's start time, so
// reopening the app shows the right time; the server alone decides whether 20
// minutes have passed. Finish waits for 20:00 here too, so nobody taps it early.
const MINIMUM = 20 * 60;
// The phone's clock, ticking each second. The server has no "now" to match,
// so its render shows a placeholder and the phone fills the time in.
const everySecond = (tick: () => void) => { const timer = setInterval(tick, 1000); return () => clearInterval(timer); };
const phoneSecond = () => Math.floor(Date.now() / 1000);
const noSecond = () => null;
function WorkoutTimer({ running }: { running: NonNullable<Holiday["running"]> }) {
  const started = Math.floor(Date.parse(running.startedAt) / 1000);
  const now = useSyncExternalStore(everySecond, phoneSecond, noSecond);
  const seconds = now === null ? 0 : Math.max(0, now - started);
  const clock = now === null ? "–:––" : `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const ready = now !== null && seconds >= MINIMUM;
  const label = workouts.find(([value]) => value === running.workout)?.[1] ?? "Workout";
  return (
    <div className="holiday-timer">
      <div className="holiday-timer-top">
        <span>{label}</span>
        <time aria-label={`${Math.floor(seconds / 60)} minutes so far`} dateTime={`PT${seconds}S`}>{clock}</time>
      </div>
      <div className="holiday-timer-bar" role="progressbar" aria-label="Towards 20 minutes" aria-valuemin={0} aria-valuemax={MINIMUM}
        aria-valuenow={Math.min(seconds, MINIMUM)}><div style={{ width: `${Math.min(seconds / MINIMUM, 1) * 100}%` }} /></div>
      <p className="holiday-pass-hint">{ready ? "20 minutes done. Finish when you’re ready." : `It counts at 20:00, ${Math.ceil((MINIMUM - seconds) / 60)} min to go.`}</p>
      <div className="holiday-timer-actions">
        <ActionForm action="/api/survivor/workout-finish">
          <button type="submit" className="holiday-timer-finish" disabled={!ready}>Finish</button>
        </ActionForm>
        <ActionForm action="/api/survivor/workout-cancel">
          <button type="submit" className="holiday-timer-cancel">Cancel</button>
        </ActionForm>
      </div>
    </div>
  );
}

// A switch you slide (Nash, 4 Dec: a tap must not change it). Released past
// 85% of the way, it submits the form; dragged less, it springs back; a tap
// only nudges the thumb to show it slides. Enter or Space still switch it, so
// keyboards and screen readers can use it (their clicks have no pointer).
// onFlip turns the card at once; refused (a limit, offline…), it turns back
// and the notice says why.
function SlideSwitch({ on, label, onFlip }: { on: boolean; label: string; onFlip: (next: boolean) => void }) {
  const form = useRef<HTMLFormElement>(null);
  const track = useRef<HTMLButtonElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const [offset, setOffset] = useState(0);
  const drag = useRef<{ start: number; max: number; moved: boolean } | null>(null);

  function nudge() {
    thumb.current?.animate?.([{ transform: "translateX(0)" }, { transform: "translateX(28px)" }, { transform: "translateX(0)" }],
      { duration: 420, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" });
  }
  function down(event: PointerEvent<HTMLButtonElement>) {
    if (!track.current) return;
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
    if (current.moved && offset >= current.max * 0.85) form.current?.requestSubmit();
    else setOffset(0);
  }

  return (
    <ActionForm ref={form} action="/api/survivor/holiday" className="holiday-switch-form" quiet={["on", "off"]} settleMs={900}
      onStart={() => onFlip(!on)} onDone={(outcome) => { if (outcome !== (on ? "off" : "on")) onFlip(on); }}>
      <input type="hidden" name="on" value={on ? "0" : "1"} />
      <button ref={track} type="submit" role="switch" aria-checked={on} aria-label={on ? "Holiday mode, on. Turn off" : "Holiday mode, off. Turn on"}
        className="holiday-switch" data-on={on || undefined}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; setOffset(0); }}
        // A pointer click (tap or mouse, detail > 0) never submits: only a full slide does.
        onClick={(event) => { if (event.detail > 0) { event.preventDefault(); if (offset === 0) nudge(); } }}>
        <span className="holiday-switch-label" aria-hidden="true">{label}</span>
        <span ref={thumb} className="holiday-switch-thumb" aria-hidden="true" style={offset ? { transform: `translateX(${offset}px)`, transition: "none" } : undefined}>
          {on ? <Dumbbell size={18} /> : <Plane size={18} />}
        </span>
      </button>
    </ActionForm>
  );
}
