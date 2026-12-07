"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Check, Minus, Plus, Share2, Trash2, TrendingUp, Trophy } from "lucide-react";
import { changeSince, formatDay, formatValue, limits, showsPb, timeParts, validateEntry, type Entry, type Exercise, type Unit } from "@/lib/domain/benchmark-view";
import { failureText, type BenchmarksApi, type Recorded } from "@/lib/member/benchmarks-client";
import { HistoryChart } from "./charts";
import { Sheet } from "./sheet";

const unitWords: Record<Unit, string> = { kg: "Weight · kg and reps", reps: "Reps · most in one go", seconds: "Time · lower is better" };

type Done = Recorded & { value: number; reps: number | null; hadBefore: boolean; before: Exercise["best"] };
type ShareState = "idle" | "sharing" | "shared" | string;

// Tap a card: the whole story of one exercise. Newest number first, first
// against best, the line, the history (delete your own), and a form to log a new
// number with inputs that fit the unit. A personal best gets a small celebration
// and an optional "Share my PB"; nothing goes to Community unless it is tapped.
export function BenchmarkSheet({ exercise, today, api, weekOne, challengePoints, onClose, onChanged }: {
  exercise: Exercise;
  today?: string;
  api: BenchmarksApi;
  // True for the 1,000 m row while week 1 is running and the challenge isn't done yet.
  weekOne: boolean;
  // What the Summer Benchmark pays, when the season says (else the line leaves the number out).
  challengePoints?: number;
  onClose: () => void;
  onChanged: () => Promise<void> | void;
}) {
  const [done, setDone] = useState<Done | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const latest = exercise.entries[0] ?? null;
  const change = changeSince(exercise, today);
  const pb = showsPb(exercise);
  const titleId = useId();

  useEffect(() => { if (done) panel.current?.scrollIntoView?.({ block: "nearest" }); }, [done]);

  return (
    <Sheet labelId={titleId} title={exercise.name} subtitle={unitWords[exercise.unit]} onClose={onClose}>
      {done && <ResultPanel done={done} exercise={exercise} today={today} api={api} challengePoints={challengePoints} onChanged={onChanged} panel={panel} />}

      <section className="bm-hero" aria-label="Latest number">
        {latest ? <>
          <p className="bm-hero-label">Latest{pb && <span className="bm-badge"><Trophy size={13} aria-hidden="true" />PB</span>}</p>
          <strong className="bm-hero-value">{formatValue(exercise.unit, latest)}</strong>
          <p className="bm-muted">Set {formatDay(latest.recordedOn, today)}</p>
          {change && <p className="bm-change"><TrendingUp size={16} aria-hidden="true" /><strong>{change.text}</strong> since {change.since}</p>}
          {!change && exercise.entries.length > 1 && <p className="bm-muted">Your first number is still your best. Time to beat it.</p>}
          {exercise.entries.length === 1 && <p className="bm-muted">Come back after the summer and beat it.</p>}
        </> : <>
          <p className="bm-hero-label">No number yet</p>
          <p className="bm-muted">Log your first below. It stays private to you.</p>
        </>}
      </section>

      <HistoryChart exercise={exercise} today={today} />

      <LogForm exercise={exercise} api={api} weekOne={weekOne} challengePoints={challengePoints} onSaved={async (saved) => {
        setDone({ ...saved, hadBefore: exercise.entries.length > 0, before: exercise.best });
        await onChanged();
      }} />

      {exercise.entries.length > 0 && <History exercise={exercise} today={today} api={api} onChanged={onChanged} />}
    </Sheet>
  );
}

// ---- Logging a number ----
function Stepper({ label, suffix, value, onChange, step, min, max, placeholder, start, decimal }: {
  label: string; suffix?: string; value: string; onChange: (next: string) => void; step: number; min: number; max: number; placeholder: string; start: number; decimal?: boolean;
}) {
  const id = useId();
  const nudge = (direction: 1 | -1) => {
    const current = Number(value);
    const base = value.trim() === "" || !Number.isFinite(current) ? start - direction * step : current;
    const next = Math.min(max, Math.max(min, Math.round((base + direction * step) * 2) / 2));
    onChange(String(next));
  };
  return (
    <div className="bm-field">
      <label htmlFor={id}>{label}{suffix && <span> ({suffix})</span>}</label>
      <div className="bm-stepper">
        <button type="button" className="bm-step" onClick={() => nudge(-1)} aria-label={`Less ${label.toLowerCase()}`}><Minus size={20} aria-hidden="true" /></button>
        <input id={id} value={value} onChange={(event) => onChange(event.target.value)} inputMode={decimal ? "decimal" : "numeric"} placeholder={placeholder} autoComplete="off" enterKeyHint="done" />
        <button type="button" className="bm-step" onClick={() => nudge(1)} aria-label={`More ${label.toLowerCase()}`}><Plus size={20} aria-hidden="true" /></button>
      </div>
    </div>
  );
}

function LogForm({ exercise, api, weekOne, challengePoints, onSaved }: {
  exercise: Exercise; api: BenchmarksApi; weekOne: boolean; challengePoints?: number; onSaved: (saved: Recorded & { value: number; reps: number | null }) => Promise<void>;
}) {
  const last = exercise.entries[0];
  const [kg, setKg] = useState(last && exercise.unit === "kg" ? String(last.value) : "");
  const [reps, setReps] = useState(last && exercise.unit !== "seconds" ? String(exercise.unit === "kg" ? (last.reps ?? "") : last.value) : "");
  const [minutes, setMinutes] = useState("");
  const [seconds, setSeconds] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const checked = validateEntry(exercise.unit, { kg, reps, minutes, seconds });
    if (!checked.ok) { setError(checked.message); return; }
    setError(null);
    setBusy(true);
    const result = await api.record({ exerciseId: exercise.id, value: checked.value, reps: checked.reps });
    setBusy(false);
    if (!result.ok) { setError(failureText(result.error, "save")); return; }
    setSeconds(""); setMinutes("");
    await onSaved({ entryId: result.entryId, pb: result.pb, challenge: result.challenge, sideQuest: result.sideQuest, value: checked.value, reps: checked.reps });
  }

  return (
    <form className="bm-log" onSubmit={submit} noValidate aria-busy={busy}>
      <h3>{exercise.entries.length === 0 ? "Set your first number" : "Log a new number"}</h3>
      {weekOne && <p className="bm-note"><Trophy size={16} aria-hidden="true" />Logging your row in week 1 also does the Summer Benchmark challenge{challengePoints === undefined ? "" : ` (+${challengePoints})`}.</p>}
      {exercise.unit === "kg" && <div className="bm-fields" data-one>
        <Stepper label="Weight" suffix="kg" value={kg} onChange={setKg} step={limits.kg.step} min={limits.kg.min} max={limits.kg.max} placeholder="60" start={20} decimal />
        <Stepper label="Reps" value={reps} onChange={setReps} step={1} min={limits.liftReps.min} max={limits.liftReps.max} placeholder="5" start={5} />
      </div>}
      {exercise.unit === "reps" && <div className="bm-fields" data-one>
        <Stepper label="Reps" value={reps} onChange={setReps} step={1} min={limits.reps.min} max={limits.reps.max} placeholder="10" start={10} />
      </div>}
      {exercise.unit === "seconds" && <div className="bm-fields">
        <div className="bm-field"><label htmlFor={`${exercise.id}-min`}>Minutes</label>
          <input id={`${exercise.id}-min`} className="bm-time-input" value={minutes} onChange={(event) => setMinutes(event.target.value)} inputMode="numeric" placeholder={last ? String(timeParts(last.value).minutes) : "4"} autoComplete="off" /></div>
        <div className="bm-field"><label htmlFor={`${exercise.id}-sec`}>Seconds</label>
          <input id={`${exercise.id}-sec`} className="bm-time-input" value={seconds} onChange={(event) => setSeconds(event.target.value)} inputMode="numeric" placeholder={last ? String(timeParts(last.value).seconds).padStart(2, "0") : "05"} autoComplete="off" /></div>
      </div>}
      {error && <p className="bm-error" role="alert">{error}</p>}
      <button type="submit" className="survivor-button bm-save" disabled={busy}>{busy ? "Saving…" : "Save number"}</button>
    </form>
  );
}

// ---- After saving ----
function ResultPanel({ done, exercise, today, api, challengePoints, onChanged, panel }: {
  done: Done; exercise: Exercise; today?: string; api: BenchmarksApi; challengePoints?: number; onChanged: () => Promise<void> | void; panel: React.RefObject<HTMLDivElement | null>;
}) {
  const [share, setShare] = useState<ShareState>("idle");
  const celebrate = done.pb && done.hadBefore;
  const value = formatValue(exercise.unit, done);

  async function shareIt() {
    setShare("sharing");
    const result = await api.share(done.entryId);
    if (result.ok) { setShare("shared"); await onChanged(); } else setShare(failureText(result.error, "share"));
  }

  return (
    <div ref={panel} className="bm-result" data-pb={celebrate || undefined} role="status">
      {celebrate ? <>
        <div className="bm-burst" aria-hidden="true">
          {Array.from({ length: 10 }, (_, index) => <span key={index} style={{ "--a": `${index * 36}deg` } as React.CSSProperties} />)}
          <Trophy size={30} />
        </div>
        <p className="bm-result-kicker">New personal best</p>
        <strong className="bm-result-value">{value}</strong>
        {done.before && <p className="bm-muted">Your best was {formatValue(exercise.unit, done.before)} on {formatDay(done.before.recordedOn, today)}.</p>}
        {share === "shared" ? <p className="bm-shared"><Check size={18} aria-hidden="true" />Shared to Community</p>
          : <button type="button" className="survivor-button" onClick={shareIt} disabled={share === "sharing"}><Share2 size={18} aria-hidden="true" />{share === "sharing" ? "Sharing…" : "Share my PB"}</button>}
        {share !== "idle" && share !== "sharing" && share !== "shared" && <p className="bm-error" role="alert">{share}</p>}
        <p className="bm-muted">Only shared if you tap the button. Otherwise it stays private.</p>
      </> : <>
        <p className="bm-result-kicker"><Check size={18} aria-hidden="true" />Saved</p>
        <strong className="bm-result-value">{value}</strong>
        <p className="bm-muted">{done.hadBefore ? "Added to your history. Keep going." : "Your first number is set. Come back after the summer and beat it."}</p>
      </>}
      {done.challenge === "done" && <p className="bm-bonus"><Check size={18} aria-hidden="true" />Summer Benchmark challenge done{challengePoints === undefined ? "" : ` +${challengePoints}`}</p>}
      {done.challenge === "already" && <p className="bm-bonus"><Check size={18} aria-hidden="true" />Summer Benchmark challenge already done</p>}
      {done.sideQuest && <p className="bm-bonus"><Check size={18} aria-hidden="true" />Beat Your Benchmark done +{done.sideQuest.points}</p>}
    </div>
  );
}

// ---- The history, newest first ----
function History({ exercise, today, api, onChanged }: { exercise: Exercise; today?: string; api: BenchmarksApi; onChanged: () => Promise<void> | void }) {
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function remove(entry: Entry) {
    setBusy(entry.id);
    const result = await api.remove(entry.id);
    setBusy(null);
    if (!result.ok) { setError(failureText(result.error, "delete")); return; }
    setAsking(null);
    setError(null);
    await onChanged();
  }

  return (
    <section className="bm-history" aria-labelledby={`${exercise.id}-history`}>
      <h3 id={`${exercise.id}-history`}>History</h3>
      <ol>
        {exercise.entries.map((entry) => (
          <li key={entry.id} data-pb={entry.pb || undefined}>
            <span className="bm-history-date">{formatDay(entry.recordedOn, today)}</span>
            <span className="bm-history-value">{formatValue(exercise.unit, entry)}</span>
            <span className="bm-history-tags">
              {entry.pb && <span className="bm-badge"><Trophy size={12} aria-hidden="true" />PB</span>}
              {entry.shared && <span className="bm-badge" data-tone="soft">On Community</span>}
            </span>
            {asking === entry.id ? (
              <span className="bm-confirm">
                <button type="button" className="bm-text-button" onClick={() => setAsking(null)}>Keep</button>
                <button type="button" className="bm-text-button" data-danger onClick={() => remove(entry)} disabled={busy === entry.id}>{busy === entry.id ? "Deleting…" : "Delete"}</button>
              </span>
            ) : (
              <button type="button" className="bm-icon-button bm-delete" onClick={() => setAsking(entry.id)} aria-label={`Delete ${formatValue(exercise.unit, entry)} from ${formatDay(entry.recordedOn, today)}`}>
                <Trash2 size={18} aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ol>
      {error && <p className="bm-error" role="alert">{error}</p>}
    </section>
  );
}
