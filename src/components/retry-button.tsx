"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";

// "Try again" on a page whose data didn't load (QA, 11 Dec: the pages said "Please try again" with nothing to tap).
// Reads the page's server data again in place; the page shows what it gets.
export function RetryButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" className="page-error-retry" disabled={pending} aria-busy={pending}
      onClick={() => start(() => router.refresh())}>
      {pending ? "Trying again…" : "Try again"}
    </button>
  );
}
