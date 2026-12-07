import type { ReactNode } from "react";
import { headers } from "next/headers";
import { AppBar } from "@/components/app-bar";
import { BottomNav } from "@/components/bottom-nav";
import { holidayGate } from "@/lib/pre-paint";

export default async function AppLayout({ children }: { children: ReactNode }) {
  // The script policy only runs inline scripts that carry this request's nonce.
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <div className="app-shell">
      {/* Before first paint: paint the holiday look if it's on. */}
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: holidayGate }} />
      <AppBar />
      <main id="main-content" className="app-content" tabIndex={-1}>
        {children}
      </main>
      <BottomNav />
    </div>
  );
}
