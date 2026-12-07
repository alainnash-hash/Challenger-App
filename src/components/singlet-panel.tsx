"use client";

import { useId, useState, useSyncExternalStore } from "react";
import { ActionForm } from "./action-form";
import { singletCuts, singletMessage, singletOutcomes, singletSizeLabel } from "@/lib/domain/singlet";

const endDate = new Intl.DateTimeFormat("en-AU", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

// "You made it" is shown once per device, then remembered in localStorage. Storage
// can be blocked (private windows): then it is remembered for this visit only,
// and if even that is lost it simply shows again.
const storageKey = (season: string) => `ahp-singlet-seen:${season}`;
const seenThisVisit = new Set<string>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

function isSeen(season: string) {
  if (seenThisVisit.has(season)) return true;
  try { return localStorage.getItem(storageKey(season)) !== null; } catch { return false; }
}

function markSeen(season: string) {
  seenThisVisit.add(season);
  try { localStorage.setItem(storageKey(season), "1"); } catch { /* remembered for this visit only */ }
  listeners.forEach((listener) => listener());
}

// Under the progress bar of the Survivor card, from the moment the member's own
// count reaches the target (the card checks that; before it there is nothing
// here at all). The reveal, then the singlet size: chips and Save, and once
// saved the size with "Change" until the season ends. Styles: the singlet block
// at the end of globals.css.
export function SingletPanel({ season, target, endsOn, running, singletSize, pick = true }: {
  season: string; target: number; endsOn?: string; running: boolean; singletSize: string | null;
  // false: only the "you made it" reveal; the size is asked for elsewhere (SingletLock on the Rewards tab).
  pick?: boolean;
}) {
  const groupId = useId();
  // The server render (and the first paint) leave the reveal out; it comes in once the browser says it hasn't been seen.
  const seen = useSyncExternalStore(subscribe, () => isSeen(season), () => true);
  const [saved, setSaved] = useState<string | null>(null);
  const size = saved ?? singletSize;
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState<string | null>(null);
  const [message, setMessage] = useState<ReturnType<typeof singletMessage> | null>(null);

  const picking = pick && running && (size === null || editing);
  const picked = choice ?? size;
  const until = endsOn ? endDate.format(new Date(`${endsOn}T00:00:00Z`)) : "the season ends";

  function done(outcome: string) {
    setMessage(singletMessage(outcome, target));
    if (outcome !== "saved") return;
    setSaved(picked);
    setEditing(false);
    setChoice(null);
    markSeen(season);
  }

  return (
    <div className="singlet-panel">
      {!seen && (
        <section className="singlet-reveal" aria-labelledby={`${groupId}-made-it`}>
          <span className="singlet-number" aria-hidden="true">{target}</span>
          <div className="singlet-reveal-text">
            <h3 id={`${groupId}-made-it`}>You made it: {target} sessions.</h3>
            <p>Your AHP Survivor singlet is earned.</p>
            <button type="button" className="singlet-got-it" onClick={() => markSeen(season)}>Got it</button>
          </div>
        </section>
      )}

      {picking ? (
        <ActionForm className="singlet-size" action="/api/survivor/singlet" quiet={singletOutcomes} onDone={done}>
          <fieldset>
            <legend>{size ? "Change your singlet size" : "What size singlet?"}</legend>
            <p className="singlet-hint">{size ? `Pick the size you want. You can change it until ${until}.` : "Pick the cut and size you wear."}</p>
            {singletCuts.map((cut) => (
              <div key={cut.id} role="group" aria-label={cut.label} className="singlet-group">
                <p className="singlet-group-name" aria-hidden="true">{cut.label}</p>
                <div className="singlet-chips">
                  {cut.sizes.map((value) => {
                    const id = `${cut.id}-${value}`;
                    return (
                      <label key={id} className="singlet-chip">
                        <input type="radio" name="size" value={id} checked={picked === id} onChange={() => setChoice(id)} aria-label={`${cut.label} ${value.toUpperCase()}`} />
                        <span aria-hidden="true">{value.toUpperCase()}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </fieldset>
          <div className="singlet-actions">
            <button type="submit" className="singlet-save" disabled={!picked || picked === size}>Save size</button>
            {size && <button type="button" className="singlet-link" onClick={() => { setEditing(false); setChoice(null); setMessage(null); }}>Cancel</button>}
          </div>
          <p className="singlet-message" role="status" data-tone={message?.tone}>{message?.text}</p>
        </ActionForm>
      ) : pick && size ? (
        <div className="singlet-saved">
          <p className="singlet-saved-size"><span>Singlet size</span><strong>{singletSizeLabel(size)}</strong>
            {running && <button type="button" className="singlet-link" onClick={() => { setEditing(true); setChoice(size); setMessage(null); }}>Change</button>}</p>
          <p className="singlet-hint">{running ? `You can change it until ${until}.` : "Thanks, we have your size."}</p>
          <p className="singlet-message" role="status" data-tone={message?.tone}>{message?.text}</p>
        </div>
      ) : null}
    </div>
  );
}
