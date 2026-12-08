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
            // Load each tab, data and all, in advance, so a tap opens it at once (Nash, 4 Dec: "can it be more faster";
            // 8 Dec: "switching tabs and opening. how do we make it instant"). Default prefetch saved Supabase reads
            // (85 -> 32 per Home view in the e2e fixture) but made every tap wait for the server. Any action refreshes it.
            prefetch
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
