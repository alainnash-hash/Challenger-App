"use client";

import { useId, useState } from "react";
import { Check, Lock } from "lucide-react";
import { ActionForm } from "./action-form";
import { checkGoals, gamePlanMessage, gamePlanOutcomes, goalFields, GOAL_MAX } from "@/lib/domain/game-plan";

// The 2027 Game Plan on the week-6 challenge (Nash, 7 Dec): three goals for the next eight weeks, written here,
// private to the member and their coach (no share anywhere). Then a short coach check-in is booked and the coach
// ticks the challenge off. Saved: "Your goals ✓ · Edit". It is the same on the card and in the challenge's sheet.
export function GamePlanGoals({ goals }: { goals?: readonly string[] | null }) {
  const id = useId();
  const [saved, setSaved] = useState<readonly string[] | null>(goals && goals.length === 3 ? goals : null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<string[]>(["", "", ""]);
  const [message, setMessage] = useState<ReturnType<typeof gamePlanMessage> | null>(null);
  const [problem, setProblem] = useState<number | null>(null);

  function startEditing() {
    setDraft(saved ? [...saved] : ["", "", ""]);
    setMessage(null);
    setProblem(null);
    setEditing(true);
  }

  function done(outcome: string) {
    setMessage(gamePlanMessage(outcome));
    if (outcome !== "saved") return;
    const checked = checkGoals(draft);
    if (checked.ok) setSaved(checked.goals);
    setEditing(false);
  }

  const showForm = saved === null || editing;
  return (
    <div className="gp">
      {showForm ? (
        <ActionForm className="gp-form" action="/api/survivor/game-plan" quiet={gamePlanOutcomes} onDone={done}
          // Same words as the server's rule, checked here first so a blank one is explained next to it.
          onSubmitCapture={(event) => {
            const checked = checkGoals(draft);
            if (!checked.ok) { event.preventDefault(); event.stopPropagation(); setProblem(checked.field); setMessage(gamePlanMessage("invalid")); }
            else setProblem(null);
          }}>
          <p className="gp-title" id={`${id}-title`}>Write your 3 goals for the next 8 weeks</p>
          {goalFields.map((name, index) => (
            <div className="gp-field" key={name}>
              <label htmlFor={`${id}-${name}`}>Goal {index + 1}</label>
              <input id={`${id}-${name}`} name={name} value={draft[index]} maxLength={GOAL_MAX} autoComplete="off" required aria-invalid={problem === index || undefined}
                onChange={(event) => setDraft((now) => now.map((value, at) => (at === index ? event.target.value : value)))} />
              <span className="gp-count" aria-hidden="true">{draft[index]!.length}/{GOAL_MAX}</span>
            </div>
          ))}
          <div className="gp-actions">
            <button type="submit" className="survivor-button">Save my goals</button>
            {saved && <button type="button" className="gp-link" onClick={() => { setEditing(false); setMessage(null); setProblem(null); }}>Cancel</button>}
          </div>
        </ActionForm>
      ) : (
        <div className="gp-saved">
          <p className="gp-title"><span className="survivor-done"><Check size={18} aria-hidden="true" />Your goals</span><span className="gp-dot" aria-hidden="true">·</span>
            <button type="button" className="gp-link" onClick={startEditing}>Edit</button></p>
          <ol className="gp-list">{saved!.map((goal, index) => <li key={index}>{goal}</li>)}</ol>
        </div>
      )}
      <p className="gp-status" role="status" data-tone={message?.tone}>{message?.text}</p>
      <p className="gp-note">Book a short coach check-in; your coach ticks it off.</p>
      <p className="gp-private"><Lock size={14} aria-hidden="true" />Only you and your coach can see your goals.</p>
    </div>
  );
}
