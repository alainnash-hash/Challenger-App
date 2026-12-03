import type { ReactNode } from "react";
import { headers } from "next/headers";
import { BottomNav } from "@/components/bottom-nav";
import { Intro, introGate } from "@/components/intro";

export default async function AppLayout({ children }: { children: ReactNode }) {
  // The script policy only runs inline scripts that carry this request's nonce.
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <div className="app-shell">
      <script nonce={nonce} dangerouslySetInnerHTML={{ __html: introGate }} />
      {/* Marker for Paper shaders: its rules are in globals.css, so it must not inject a style tag. */}
      <style data-paper-shader="" nonce={nonce} />
      <Intro />
      <main id="main-content" className="app-content" tabIndex={-1}>
        {children}
      </main>
      <BottomNav />
    </div>
  );
}
