import { useId } from "react";
import { chartOf, formatDay, formatValue, oldestFirst, type Exercise } from "@/lib/domain/benchmark-view";

// The small line on a card: the member's numbers over time, better always up.
export function Sparkline({ exercise }: { exercise: Pick<Exercise, "better" | "entries"> }) {
  const id = useId();
  const W = 120;
  const H = 34;
  const { points, path, area } = chartOf(exercise, W, H, 5);
  const last = points.at(-1);
  if (!last) return null;
  return (
    <svg className="bm-spark" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--primary)", stopOpacity: 0.35 }} />
          <stop offset="1" style={{ stopColor: "var(--primary)", stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      {points.length > 1 ? <>
        <path d={area} fill={`url(#${id})`} />
        <path className="bm-spark-line" d={path} pathLength={1} fill="none" vectorEffect="non-scaling-stroke" />
      </> : <line className="bm-spark-base" x1="5" x2={W - 5} y1={last.y} y2={last.y} vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}

const W = 330;
const H = 150;
const LEFT = 8;
const RIGHT = 8;
const TOP = 14;
const BOTTOM = 26;

// The full history: a line with a dot for each number, the best one ringed. A
// time is drawn upside down so that getting faster always climbs. The picture is
// for eyes; the table beside it (screen readers only) holds the same numbers.
export function HistoryChart({ exercise, today }: { exercise: Exercise; today?: string }) {
  const id = useId();
  const plotW = W - LEFT - RIGHT;
  const plotH = H - TOP - BOTTOM;
  const { points, path, area } = chartOf(exercise, plotW, plotH, 8);
  const sorted = oldestFirst(exercise.entries);
  if (points.length < 2) return null;
  const best = exercise.best?.id;
  const rows = [0, 0.5, 1].map((t) => TOP + 8 + t * (plotH - 16));
  const word = exercise.better === "lower" ? "lower is better" : "higher is better";
  return (
    <figure className="bm-chart">
      <svg viewBox={`0 0 ${W} ${H}`} aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" style={{ stopColor: "var(--primary)", stopOpacity: 0.32 }} />
            <stop offset="1" style={{ stopColor: "var(--primary)", stopOpacity: 0 }} />
          </linearGradient>
        </defs>
        {rows.map((y) => <line key={y} className="bm-grid" x1={LEFT} x2={W - RIGHT} y1={y} y2={y} />)}
        <g transform={`translate(${LEFT} ${TOP})`}>
          <path d={area} fill={`url(#${id})`} className="bm-chart-area" />
          <path d={path} className="bm-chart-line" pathLength={1} fill="none" />
          {points.map((point, index) => {
            const isBest = point.entry.id === best;
            const isLast = index === points.length - 1;
            return <g key={point.entry.id}>
              {isBest && <circle className="bm-dot-ring" cx={point.x} cy={point.y} r={9} />}
              <circle className="bm-dot" data-best={isBest || undefined} data-last={isLast || undefined} cx={point.x} cy={point.y} r={isBest || isLast ? 5 : 3.5} />
            </g>;
          })}
        </g>
        <text className="bm-axis" x={LEFT} y={H - 6}>{formatDay(sorted[0]!.recordedOn, today)}</text>
        <text className="bm-axis" x={W - RIGHT} y={H - 6} textAnchor="end">{formatDay(sorted.at(-1)!.recordedOn, today)}</text>
      </svg>
      <figcaption className="bm-muted">{exercise.unit === "seconds" ? "A faster time climbs the line." : "A higher number climbs the line."} Ringed dot: your best.</figcaption>
      <div className="sr-only"><table>
        <caption>{exercise.name} over time, oldest first ({word}).</caption>
        <thead><tr><th scope="col">Date</th><th scope="col">Result</th></tr></thead>
        <tbody>{sorted.map((entry) => <tr key={entry.id}><th scope="row">{formatDay(entry.recordedOn, today)}</th><td>{formatValue(exercise.unit, entry)}{entry.id === best ? ", your best" : ""}</td></tr>)}</tbody>
      </table></div>
    </figure>
  );
}
