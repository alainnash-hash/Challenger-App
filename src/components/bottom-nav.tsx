"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { CSSProperties } from "react";
import { Gift, House, Target, Users } from "lucide-react";

const items = [
  { href: "/", label: "Home", icon: House },
  { href: "/missions", label: "Missions", icon: Target },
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
        {items.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            // Default prefetch: each tab's shell and loading screen come in advance, its member data on the tap.
            // Full prefetch (Nash, 4 Dec: "can it be more faster") loaded all four tabs' data on every page view:
            // 85 Supabase requests per Home view in the e2e fixture, 32 now (Nash, 8 Dec: "improve speed").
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
