import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Inter, Space_Grotesk } from "next/font/google";
import { headers } from "next/headers";
import { connection } from "next/server";
import { SwRegister } from "@/components/sw-register";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const spaceGrotesk = Space_Grotesk({
  variable: "--font-space-grotesk",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "AHP Rewards",
  description: "Member rewards for Asset Health & Performance.",
  appleWebApp: {
    capable: true,
    title: "AHP Rewards",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: "/icons/icon-192.png",
    apple: "/icons/apple-touch-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#0E0F12",
  viewportFit: "cover",
};

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  // Render per request so each page carries its own script nonce (see src/proxy.ts).
  await connection();
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html
      lang="en-AU"
      className={`dark ${inter.variable} ${spaceGrotesk.variable} antialiased`}
      // The pre-paint checks (holiday look, welcome splash) mark this element before React loads.
      suppressHydrationWarning
    >
      <body>
        <a className="skip-link" href="#main-content">Skip to content</a>
        {/* Marker for Paper shaders: their rules are in globals.css, so they must not inject a style tag. */}
        <style data-paper-shader="" nonce={nonce} />
        {children}
        <SwRegister />
      </body>
    </html>
  );
}
