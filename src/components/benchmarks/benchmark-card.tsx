import { Dumbbell, Plus, Repeat, Timer, Trophy } from "lucide-react";
import { formatDay, formatValue, showsPb, type Exercise, type Unit } from "@/lib/domain/benchmark-view";
import { Sparkline } from "./charts";

export const unitIcon: Record<Unit, typeof Dumbbell> = { kg: Dumbbell, reps: Repeat, seconds: Timer };

// One exercise in the grid: its name, the latest number big, the date it was
// set and a small line of the history. Tap for the detail sheet.
export function BenchmarkCard({ exercise, today, tag, onOpen }: { exercise: Exercise; today?: string; tag?: string; onOpen: () => void }) {
  const Icon = unitIcon[exercise.unit];
  const latest = exercise.entries[0] ?? exercise.latest;
  const pb = showsPb(exercise);
  return (
    <button type="button" className="bm-card" data-empty={!latest || undefined} data-pb={pb || undefined} onClick={onOpen}>
      <span className="bm-card-top">
        <span className="bm-card-icon"><Icon size={18} aria-hidden="true" /></span>
        {pb ? <span className="bm-badge"><Trophy size={13} aria-hidden="true" />PB</span>
          : tag ? <span className="bm-badge" data-tone="soft">{tag}</span> : null}
      </span>
      <span className="bm-card-name">{exercise.name}</span>
      {latest ? <>
        <strong className="bm-card-value">{formatValue(exercise.unit, latest)}</strong>
        <span className="bm-card-date">Set {formatDay(latest.recordedOn, today)}</span>
        <Sparkline exercise={exercise} />
      </> : <span className="bm-card-empty"><Plus size={16} aria-hidden="true" />Set your first number</span>}
    </button>
  );
}

// The last tile in the grid.
export function AddCard({ onOpen, disabled }: { onOpen: () => void; disabled?: boolean }) {
  return (
    <button type="button" className="bm-card bm-add" onClick={onOpen} disabled={disabled}>
      <span className="bm-card-icon"><Plus size={20} aria-hidden="true" /></span>
      <span className="bm-card-name">Add an exercise</span>
      <span className="bm-card-date">Track your own</span>
    </button>
  );
}
