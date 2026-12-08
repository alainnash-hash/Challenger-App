import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { UserRound, X } from "lucide-react";

// The app's top bar (Nash's reference, 2026-12-03): the gym logo on the left,
// the You button on the right (the member's own training; the Account page is
// one tap on from there). A page opened from the bar shows a close button back
// to Home instead.
// `face` (the member's photo) replaces the plain icon in the You button.
export function AppBar({ closeHref, face }: { closeHref?: string; face?: ReactNode }) {
  return (
    <header className="app-bar">
      <div className="app-bar-inner">
        <Link className="app-bar-logo" href="/" aria-label="Asset Health & Performance home">
          <Image src="/ahp-logo.png" alt="" width={480} height={380} unoptimized priority />
        </Link>
        {closeHref
          ? <Link className="profile-link" href={closeHref} aria-label="Close"><X size={20} aria-hidden="true" /></Link>
          : <Link className="profile-link" href="/you" prefetch={false} aria-label="You">{face ?? <UserRound size={20} aria-hidden="true" />}</Link>}
      </div>
    </header>
  );
}
