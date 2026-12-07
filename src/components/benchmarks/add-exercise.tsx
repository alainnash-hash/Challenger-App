"use client";

import { useId, useState, type FormEvent } from "react";
import { Dumbbell, Repeat, Timer } from "lucide-react";
import { limits, measures, validateExercise, type Exercise, type Measure } from "@/lib/domain/benchmark-view";
import { failureText, type BenchmarksApi } from "@/lib/member/benchmarks-client";
import { Sheet } from "./sheet";

const icons: Record<Measure, typeof Dumbbell> = { weight: Dumbbell, reps: Repeat, time: Timer };

// "Add an exercise": a name, then how it is measured. Time is lower-is-better
// by itself; weight and reps are higher.
export function AddExercise({ existing, api, onAdded, onClose }: { existing: Exercise[]; api: BenchmarksApi; onAdded: (exercise: Exercise) => void; onClose: () => void }) {
  const titleId = useId();
  const nameId = useId();
  const [name, setName] = useState("");
  const [measure, setMeasure] = useState<Measure | "">("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const checked = validateExercise({ name, measure }, existing);
    if (!checked.ok) { setError(checked.message); return; }
    setError(null);
    setBusy(true);
    const result = await api.addExercise({ name: checked.name, unit: checked.unit, better: checked.better });
    setBusy(false);
    if (!result.ok) { setError(failureText(result.error, "add")); return; }
    onAdded(result.exercise);
  }

  return (
    <Sheet labelId={titleId} title="Add an exercise" subtitle="Your own benchmark, private to you" onClose={onClose}>
      <form className="bm-log bm-add-form" onSubmit={submit} noValidate aria-busy={busy}>
        <div className="bm-field">
          <label htmlFor={nameId}>Name</label>
          <input id={nameId} className="bm-name-input" value={name} onChange={(event) => setName(event.target.value)} maxLength={limits.name.max} placeholder="Strict press" autoComplete="off" />
        </div>
        <fieldset className="bm-kinds">
          <legend>How is it measured?</legend>
          {(Object.keys(measures) as Measure[]).map((key) => {
            const Icon = icons[key];
            return (
              <label key={key} className="bm-kind" data-on={measure === key || undefined}>
                <input type="radio" name="measure" value={key} checked={measure === key} onChange={() => setMeasure(key)} />
                <Icon size={22} aria-hidden="true" />
                <span><strong>{measures[key].label}</strong><small>{measures[key].blurb}</small></span>
              </label>
            );
          })}
        </fieldset>
        {error && <p className="bm-error" role="alert">{error}</p>}
        <button type="submit" className="survivor-button bm-save" disabled={busy}>{busy ? "Adding…" : "Add exercise"}</button>
      </form>
    </Sheet>
  );
}
