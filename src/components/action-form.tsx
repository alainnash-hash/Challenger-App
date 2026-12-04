"use client";

import { useRouter } from "next/navigation";
import { useState, type ComponentProps, type FormEvent } from "react";

// A form that does its action without reloading the page (Nash, 4 Dec: "does
// the whole page need to refresh"). It posts in the background, asks the
// server for a short JSON answer, tells LiveNotice what happened, and refreshes
// only the data. Before the page's scripts load it is a plain form: the same
// action, with a redirect back.
export const actionEvent = "ahp-action";
export type ActionDetail = { outcome: string };

// onStart: runs as the request leaves (the holiday card flips then).
// quiet: outcomes the screen already shows, so the notice stays out of the way.
// settleMs: wait this long from the start before refreshing the page's data,
// so a running animation isn't interrupted (the holiday flip).
export function ActionForm({ action, onStart, onDone, quiet = [], resetOnSuccess = false, settleMs = 0, children, ...props }: Omit<ComponentProps<"form">, "action" | "method" | "onSubmit"> & {
  action: string;
  onStart?: () => void;
  onDone?: (outcome: string) => void;
  quiet?: string[];
  resetOnSuccess?: boolean;
  settleMs?: number;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const body = new FormData(form);
    const settled = new Promise((resolve) => setTimeout(resolve, settleMs));
    setPending(true);
    onStart?.();
    let outcome = "unavailable";
    try {
      const response = await fetch(action, { method: "POST", body, headers: { Accept: "application/json" } });
      if (response.status === 401) { window.location.assign("/join"); return; }
      const reply = (await response.json().catch(() => null)) as { outcome?: unknown } | null;
      if (typeof reply?.outcome === "string") outcome = reply.outcome;
    } catch {
      // Offline or the server didn't answer: say so, change nothing.
    }
    setPending(false);
    if (resetOnSuccess && !["invalid", "unavailable", "limited"].includes(outcome)) form.reset();
    onDone?.(outcome);
    if (!quiet.includes(outcome)) window.dispatchEvent(new CustomEvent<ActionDetail>(actionEvent, { detail: { outcome } }));
    if (settleMs > 0) await settled;
    router.refresh();
  }

  return (
    <form method="post" action={action} onSubmit={submit} data-pending={pending || undefined} aria-busy={pending} {...props}>
      {children}
    </form>
  );
}
