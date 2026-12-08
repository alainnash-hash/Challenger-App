"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { CSSProperties } from "react";
import { Gift, House, Target, Users } from "lucide-react";

const items = [
  { href: "/", label: "Home", icon: House, full: true },
  { href: "/missions", label: "Missions", icon: Target, full: true },
  { href: "/rewards", label: "Rewards", icon: Gift },
  { href: "/community", label: "Community", icon: Users },
];

// The floating nav. One highlight pill slides to the current tab with a
// springy overshoot, so you see it travel (Nash, 4 Dec: "fluid and bouncy").
// Reduced motion: it jumps instead of sliding (globals.css).
export function BottomNav() {
  const pathname = usePathname();
  const active = items.findIndex(({ href }) => href === pathname);

  return (
    <nav className="bottom-nav" aria-label="Main">
      <div className="bottom-nav-items" style={{ "--nav-active": Math.max(active, 0) } as CSSProperties}>
        <span className="bottom-nav-highlight" aria-hidden="true" data-hidden={active < 0 || undefined} />
        {items.map(({ href, label, icon: Icon, full }) => (
          <Link
            key={href}
            href={href}
            // Home and Missions (the likely next tab) come in advance with their data, so a tap opens them at once
            // (Nash, 8 Dec: "how do we make it instant"); Rewards and Community bring only their loading screen and
            // load their data on the tap. All four with data queued 25 members opening at once for ~55 s on Vercel
            // (live test, 8 Dec; Nash: "lets do 2 first"). Any action refreshes it.
            prefetch={full ? true : undefined}
            className="bottom-nav-link"
            aria-current={pathname === href ? "page" : undefined}
          >
            <Icon size={22} aria-hidden="true" focusable="false" />
            <span>{label}</span>
          </Link>
        ))}
      </div>
    </nav>
  );
}
