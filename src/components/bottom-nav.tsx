"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Gift, House, Target, Users } from "lucide-react";

const items = [
  { href: "/", label: "Home", icon: House },
  { href: "/missions", label: "Missions", icon: Target },
  { href: "/rewards", label: "Rewards", icon: Gift },
  { href: "/community", label: "Community", icon: Users },
];

export function BottomNav() {
  const pathname = usePathname();

  return (
    <nav className="bottom-nav" aria-label="Main">
      <div className="bottom-nav-items">
        {items.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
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
