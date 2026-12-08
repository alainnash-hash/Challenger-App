"use client";

import Link from "next/link";
import { useId, useState } from "react";
import { Check, Lock } from "lucide-react";
import { ActionForm } from "./action-form";
import { goalText, type SeasonGoal } from "@/lib/domain/season-goal";
import { singletCuts, singletMessage, singletOutcomes, singletSizeLabel } from "@/lib/domain/singlet";
import { singletDay, singletPhase, singletSaved } from "@/lib/domain/singlet-preorder";

// Singlet size pre-order (Nash, 7 Dec: "they can send request already and lock it in"): anyone who has joined Summer
// Survivor can give a size now, and change it until the order cut-off; after that it is locked for ordering (a
// first pick after the cut-off is still taken). It sits on the singlet card on the Rewards tab, so nobody has to
// reach the target first. The server decides everything (set_singlet_size); this only asks and shows what it said.
type Props = {
  season: SeasonGoal & { joined: boolean; singletSize?: string | null; singletOrderBy?: string | null; singletLocked?: boolean; coach?: boolean };
};

export function SingletLock({ season }: Props) {
  const heading = useId();
  const [saved, setSaved] = useState<string | null>(null);
  const [lockedNow, setLockedNow] = useState(false);
  const size = saved ?? season.singletSize ?? null;
  const locked = lockedNow || (season.singletLocked ?? false);
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState<string | null>(null);
  const [message, setMessage] = useState<ReturnType<typeof singletMessage> | null>(null);

  const phase = singletPhase({ joined: season.joined, size, locked });
  const picked = choice ?? size;
  const until = season.singletOrderBy ? singletDay(season.singletOrderBy) : null;
  const picking = phase === "pick" || (phase === "saved" && editing);

  function done(outcome: string) {
    setMessage(singletMessage(outcome));
    if (singletSaved(outcome)) {
      setSaved(picked);
      setEditing(false);
      setChoice(null);
    } else if (outcome === "locked") {
      // Someone else's change window closed while this screen was open: show the locked state.
      setLockedNow(true);
      setEditing(false);
      setChoice(null);
    }
  }

  if (phase === "join") {
    return (
      <section className="slk" aria-labelledby={heading}>
        <h3 id={heading}>Lock in your singlet size</h3>
        <p className="slk-note">Join Summer Survivor to lock in a size.</p>
        <Link className="survivor-button slk-join" href="/">Join Summer Survivor</Link>
      </section>
    );
  }

  return (
    <section className="slk" aria-labelledby={heading}>
      {picking ? (
        <ActionForm className="slk-form" action="/api/survivor/singlet" quiet={singletOutcomes} onDone={done}>
          <fieldset>
            <legend id={heading}>{size ? "Change your singlet size" : "Lock in your singlet size"}</legend>
            {singletCuts.map((cut) => (
              <div key={cut.id} role="group" aria-label={cut.label} className="slk-group">
                <p className="slk-group-name" aria-hidden="true">{cut.label}</p>
                <div className="slk-chips">
                  {cut.sizes.map((value) => {
                    const id = `${cut.id}-${value}`;
                    return (
                      <label key={id} className="slk-chip">
                        <input type="radio" name="size" value={id} checked={picked === id} onChange={() => setChoice(id)} aria-label={`${cut.label} ${value.toUpperCase()}`} />
                        <span aria-hidden="true">{value.toUpperCase()}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </fieldset>
          <div className="slk-actions">
            <button type="submit" className="survivor-button slk-save" disabled={!picked || picked === size}>{size ? "Save new size" : "Lock in my size"}</button>
            {size && <button type="button" className="slk-link" onClick={() => { setEditing(false); setChoice(null); setMessage(null); }}>Cancel</button>}
          </div>
          <p className="slk-note">
            {locked
              ? `Size changes have closed${until ? ` (${until})` : ""}. Once you save, your size can't be changed.`
              : `${until ? `You can change it until ${until}.` : "You can change it until the order cut-off."}${season.coach ? "" : ` Earn it by hitting ${goalText(season)}.`}`}
          </p>
          <p className="slk-message" role="status" data-tone={message?.tone}>{message?.text}</p>
        </ActionForm>
      ) : (
        <div className="slk-saved">
          <h3 id={heading} className="sr-only">Your singlet size</h3>
          <p className="slk-size">
            <span>Your size: <strong>{singletSizeLabel(size!)}</strong></span>
            {phase === "locked"
              ? <span className="slk-state"><Lock size={15} aria-hidden="true" />locked for ordering</span>
              : <span className="slk-state"><Check size={16} aria-hidden="true" /><span className="sr-only">Saved</span></span>}
          </p>
          {phase === "saved" && (
            <p className="slk-change">
              <button type="button" className="slk-link" onClick={() => { setEditing(true); setChoice(size); setMessage(null); }}>Change</button>
              {until && <span>(until {until})</span>}
            </p>
          )}
          <p className="slk-message" role="status" data-tone={message?.tone}>{message?.text}</p>
        </div>
      )}
    </section>
  );
}
