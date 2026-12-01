import type { ReactNode } from "react";
import { BottomNav } from "@/components/bottom-nav";

export default function AppLayout({ children }: { children: ReactNode }) {
  return (
    <div className="app-shell">
      <main id="main-content" className="app-content" tabIndex={-1}>
        {children}
      </main>
      <BottomNav />
    </div>
  );
}
