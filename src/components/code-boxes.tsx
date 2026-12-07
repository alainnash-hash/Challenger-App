"use client";

import { useEffect, useLayoutEffect, useRef, type ClipboardEvent, type KeyboardEvent } from "react";

// The sign-in code as separate boxes, one digit each (Evan via Nash, 7 Dec).
// One labelled group for screen readers; each box says which digit it is. Typing
// moves on, Backspace on an empty box goes back, the arrow keys move, and a pasted
// or autofilled code (the phone's "from Messages/Mail" suggestion lands in the
// first box) fills every box. When the last box fills, onComplete runs once.
// Tapping anywhere on the row focuses the next empty box, so the whole row is
// the tap target (each box alone is narrower than 44px on a phone).
export function CodeBoxes({ length, value, onChange, onComplete, disabled = false, invalid = false, labelledBy, describedBy }: {
  length: number;
  value: string;
  onChange: (code: string) => void;
  onComplete: (code: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  labelledBy: string;
  describedBy?: string;
}) {
  const boxes = useRef<(HTMLInputElement | null)[]>([]);
  // The code as last set here: focus moves before React has re-rendered with it.
  const latest = useRef(value);
  useLayoutEffect(() => { latest.current = value; }, [value]);
  const digits = Array.from({ length }, (_, i) => value[i] ?? "");
  const focusBox = (i: number) => boxes.current[Math.max(0, Math.min(length - 1, i))]?.focus();
  // After a wrong code the boxes clear and come back: start again at the first.
  useEffect(() => { if (!disabled && value === "") focusBox(0); }, [disabled]); // eslint-disable-line react-hooks/exhaustive-deps

  function update(next: string, focusAt: number) {
    const code = next.replace(/\D/g, "").slice(0, length);
    latest.current = code;
    onChange(code);
    focusBox(focusAt);
    if (code.length === length) onComplete(code);
  }

  // Digits typed, autofilled or pasted into box i fill from i onwards.
  function put(i: number, raw: string) {
    const typed = raw.replace(/\D/g, "");
    if (!typed) return;
    const before = digits.slice(0, i).join("");
    // Keep what was typed before this box; gaps can't exist (focus always moves to the next empty box).
    const merged = (before + typed + digits.slice(i + typed.length).join("")).slice(0, length);
    update(merged, Math.min(before.length + typed.length, length - 1));
  }

  function onKeyDown(i: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace") {
      event.preventDefault();
      if (digits[i]) update(value.slice(0, i) + value.slice(i + 1), i);
      else if (i > 0) update(value.slice(0, i - 1) + value.slice(i), i - 1);
    } else if (event.key === "ArrowLeft") { event.preventDefault(); focusBox(i - 1); }
    else if (event.key === "ArrowRight") { event.preventDefault(); focusBox(i + 1); }
  }

  function onPaste(i: number, event: ClipboardEvent<HTMLInputElement>) {
    const text = event.clipboardData.getData("text");
    if (!/\d/.test(text)) return;
    event.preventDefault();
    // A whole code pasted anywhere fills from the first box.
    const typed = text.replace(/\D/g, "");
    if (typed.length >= length) update(typed, length - 1);
    else put(i, typed);
  }

  return (
    <div className="code-boxes" role="group" aria-labelledby={labelledBy} aria-describedby={describedBy}
      onClick={(event) => { if (event.target === event.currentTarget) focusBox(latest.current.length); }}>
      {digits.map((digit, i) => (
        <input key={i} ref={(el) => { boxes.current[i] = el; }}
          className="code-box" type="text" inputMode="numeric" pattern="[0-9]*"
          autoComplete={i === 0 ? "one-time-code" : "off"} enterKeyHint={i === length - 1 ? "go" : "next"}
          aria-label={`Digit ${i + 1} of ${length}`} aria-invalid={invalid || undefined}
          value={digit} disabled={disabled} autoFocus={i === 0}
          onFocus={(event) => { if (i > latest.current.length) focusBox(latest.current.length); else event.currentTarget.select(); }}
          onChange={(event) => put(i, event.target.value.replace(digit, "") || event.target.value)}
          onKeyDown={(event) => onKeyDown(i, event)}
          onPaste={(event) => onPaste(i, event)} />
      ))}
    </div>
  );
}
