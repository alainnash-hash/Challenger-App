import type { ReactNode } from "react";
import Link from "next/link";
import { BottomNav } from "@/components/bottom-nav";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <main id="main-content" className="app-content" tabIndex={-1}>
        <div className="account-access"><Link href="/account" prefetch={false}>Account</Link></div>
        {children}
      </main>
      <BottomNav />
    </div>
  );
}
