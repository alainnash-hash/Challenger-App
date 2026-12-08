import Link from "next/link";
import type { ReactNode } from "react";

// The Terms and Privacy pages: plain reading pages that open signed out (the sign-in screen links to them).
// The maker's credit sits at the very bottom, small and quiet (Nash, 8 Dec: "really small and unnoticable").
export function LegalPage({ title, updated, other, children }: {
  title: string;
  updated: string;
  other: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <main id="main-content" className="standalone-content legal-page" tabIndex={-1}>
      <Link href="/join" className="legal-back">Back</Link>
      <h1>{title}</h1>
      <p className="legal-updated">Last updated {updated}</p>
      {children}
      <p className="legal-other">
        See also our <Link href={other.href}>{other.label}</Link>.
      </p>
      <small className="legal-credit">Made by nashalino.work</small>
    </main>
  );
}
