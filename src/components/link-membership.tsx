"use client";

import { useEffect, useRef } from "react";
import { useFormStatus } from "react-dom";
import { Button } from "@/components/ui/button";

// The Link button shows that work is happening: linking can take a few seconds
// (several calls to the gym's system, then past visits).
export function LinkButton({ disabled = false, secondary = false }: { disabled?: boolean; secondary?: boolean }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="auth-button" variant={secondary ? "outline" : "default"} disabled={disabled || pending} aria-disabled={disabled || pending}>
      {pending ? "Linking… this can take a few seconds" : "Link my membership"}
    </Button>
  );
}

// The outcome after a link attempt arrives with a page load, where a live
// region isn't read out, so focus moves to it. The ?link= is then dropped from
// the address so a refresh doesn't show it again.
export function LinkOutcome({ message, tone }: { message: string; tone: "good" | "attention" }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    ref.current?.focus();
    try { window.history.replaceState(window.history.state, "", "/account"); } catch { /* address stays as is */ }
  }, []);
  return (
    <p ref={ref} tabIndex={-1} role={tone === "good" ? "status" : "alert"} className="account-notice" data-tone={tone}>
      {message}
    </p>
  );
}
