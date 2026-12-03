"use client";

import Link from "next/link";

// Shown if a page fails to load; nothing about the failure is shown.
export default function PageError({ reset }: { reset: () => void }) {
  return (
    <div className="missions-access" role="alert">
      <p>This page didn’t load. Please try again.</p>
      <button type="button" className="auth-button page-error-retry" onClick={() => reset()}>Try again</button>
      <Link href="/" prefetch={false}>Back to Home</Link>
    </div>
  );
}
