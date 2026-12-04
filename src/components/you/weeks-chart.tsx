import type { ProfileWeek, WeekBar } from "@/lib/domain/profile";
import { shortDate } from "@/lib/domain/profile";

const WIDTH = 312;
const TOP = 10;
const PLOT = 92;
const LABEL_Y = 124;

const barWords: Record<WeekBar, string> = {
  completed: "target met", holiday: "holiday week", saver: "covered by a streak saver", missed: "target missed", current: "this week so far", before: "before you started",
};

// "Past 12 weeks": one bar per week of session days (check-ins and away workouts), a dashed line at the
// weekly target. The picture is for eyes; the table beside it (screen readers
// only) holds the same numbers.
export function WeeksChart({ weeks, target }: { weeks: ProfileWeek[]; target: number }) {
  const started = weeks.some((week) => week.sessions > 0 || (week.bar !== "before" && week.bar !== "current"));
  const top = Math.max(target + 1, ...weeks.map((week) => week.sessions));
  const slot = WIDTH / weeks.length;
  const y = (value: number) => TOP + PLOT - (value / top) * PLOT;
  // Weeks that count towards "on target": finished, not a holiday or a saver, and since the member started.
  const counted = weeks.filter((week) => week.bar === "completed" || week.bar === "missed");
  const onTarget = counted.filter((week) => week.bar === "completed").length;

  return (
    <section className="home-card you-weeks" aria-labelledby="you-weeks-heading">
      <div className="you-card-top">
        <h2 id="you-weeks-heading">Past 12 weeks</h2>
        <p className="home-muted">Session days a week</p>
      </div>
      {started ? (
        <figure className="you-chart">
          <svg viewBox={`0 0 ${WIDTH} 132`} aria-hidden="true" focusable="false">
            <line className="you-target-line" x1="0" x2={WIDTH} y1={y(target)} y2={y(target)} />
            <text className="you-chart-label" x={WIDTH} y={y(target) - 4} textAnchor="end">Target {target}</text>
            {weeks.map((week, index) => {
              if (week.bar === "before") return <rect key={week.start} className="you-bar" data-bar="before" x={index * slot + (slot - 16) / 2} y={TOP + PLOT - 3} width="16" height="3" rx="1.5" />;
              // A holiday week is drawn at the target: the streak is safe, whatever was trained.
              const height = Math.max(3, ((week.bar === "holiday" ? Math.max(week.sessions, target) : week.sessions) / top) * PLOT);
              return <rect key={week.start} className="you-bar" data-bar={week.bar} x={index * slot + (slot - 16) / 2} y={TOP + PLOT - height} width="16" height={height} rx="5" style={{ animationDelay: `${index * 30}ms` }} />;
            })}
            <text className="you-chart-label" x="0" y={LABEL_Y}>{shortDate(weeks[0]!.start)}</text>
            <text className="you-chart-label" x={WIDTH} y={LABEL_Y} textAnchor="end">This week</text>
          </svg>
          <figcaption className="home-muted">
            {counted.length > 0 ? `On target in ${onTarget} of your last ${counted.length} ${counted.length === 1 ? "week" : "weeks"}.` : "Your first full week will show here."}
          </figcaption>
          <div className="sr-only"><table>
            <caption>Session days per week (check-ins and away workouts), oldest first. The weekly target is {target}.</caption>
            <thead><tr><th scope="col">Week starting</th><th scope="col">Session days</th><th scope="col">Result</th></tr></thead>
            <tbody>
              {weeks.map((week) => <tr key={week.start}><th scope="row">{shortDate(week.start)}</th><td>{week.sessions}</td><td>{barWords[week.bar]}</td></tr>)}
            </tbody>
          </table></div>
          <ul className="you-legend" aria-hidden="true">
            <li data-bar="completed">Target met</li><li data-bar="holiday">Holiday</li><li data-bar="saver">Saver</li><li data-bar="missed">Missed</li>
          </ul>
        </figure>
      ) : (
        <p className="home-muted you-empty">Your weeks will fill in as you train. Aim for {target} a week.</p>
      )}
    </section>
  );
}
