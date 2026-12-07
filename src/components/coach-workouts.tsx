import { Check, Dumbbell } from "lucide-react";
import type { HomeDashboardData } from "@/lib/domain/home";
import { ActionForm } from "./action-form";
import { TiltCard } from "./tilt-card";

type Workout = HomeDashboardData["workouts"][number];
// "Coach Kim" → "K": the coach's name without the title.
const initial = (coach: string) => (coach.replace(/^coach\s+/i, "").trim()[0] ?? "C").toUpperCase();
const due = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

// Coach workouts assigned to this member, on Missions where the "Your next
// workout" card was waiting for them. A coach's note is shown only here, to
// the one member it was written for. Done is the honour system, once.
// paused: on holiday this week, so no gym workouts until they're back (Nash, 4 Dec).
export function CoachWorkouts({ workouts, paused = false }: { workouts: Workout[]; paused?: boolean }) {
  if (workouts.length === 0) {
    return (
      <TiltCard still className="missions-card" aria-labelledby="missions-workout-heading">
        <p className="missions-eyebrow">FROM YOUR COACH</p>
        <h2 id="missions-workout-heading">Your next workout</h2>
        <p className="missions-muted">Your coach’s workouts will show here once they’re set.</p>
      </TiltCard>
    );
  }
  return (
    <section className="coach-workouts" aria-labelledby="missions-workout-heading">
      <h2 id="missions-workout-heading" className="sr-only">Your workouts</h2>
      {workouts.map((workout) => <WorkoutCard key={workout.id} workout={workout} paused={paused} />)}
    </section>
  );
}

function WorkoutCard({ workout, paused }: { workout: Workout; paused: boolean }) {
  const headingId = `workout-${workout.id}`;
  return (
    <TiltCard max={4} still={workout.done || paused} className="missions-card" aria-labelledby={headingId}>
      <div className="survivor-card-top">
        <p className="missions-eyebrow">FROM {workout.coach.toUpperCase()} · DUE {due.format(new Date(`${workout.dueOn}T00:00:00Z`)).toUpperCase()}</p>
        {workout.points > 0 && <span className="missions-points">+{workout.points}</span>}
      </div>
      <h3 id={headingId} className="coach-workout-title"><Dumbbell size={18} aria-hidden="true" />{workout.title}</h3>
      {workout.note && (
        <div className="coach-note">
          <span className="coach-note-avatar" aria-hidden="true">{initial(workout.coach)}</span>
          <div className="coach-note-body">
            <p className="coach-note-from">{workout.coach} · just for you</p>
            <p className="coach-note-text">{workout.note}</p>
          </div>
        </div>
      )}
      <ol className="coach-workout-exercises">
        {workout.exercises.map((exercise, index) => (
          <li key={index}><strong>{exercise.name}</strong>{exercise.detail && <span className="missions-muted"> · {exercise.detail}</span>}</li>
        ))}
      </ol>
      {workout.done ? <p className="survivor-done"><Check size={18} aria-hidden="true" />Done</p>
        : paused ? <p className="missions-muted">Paused while you’re on holiday.</p> : (
        <ActionForm action="/api/survivor/workout">
          <input type="hidden" name="workout" value={workout.id} />
          <button type="submit" className="survivor-button">Mark as done</button>
        </ActionForm>
      )}
    </TiltCard>
  );
}
