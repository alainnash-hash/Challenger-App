import type { Metadata } from "next";
import { Archivo } from "next/font/google";
import { TvScreen } from "@/components/tv/tv-screen";
import "./tv.css";

// The gym wall TV (Nash, 10 Dec). Unlisted: the TV opens /tv#k=<display key>; the key after the # never reaches the
// server or its logs, and the page sends it to /api/tv in a header. No member login, no cookies.
const archivo = Archivo({ variable: "--font-archivo", subsets: ["latin"], weight: ["500", "700", "800", "900"] });

export const metadata: Metadata = {
  title: "AHP Gym TV",
  robots: { index: false, follow: false },
};

export default function TvPage() {
  return (
    <main id="main-content" className={`tvp ${archivo.variable}`}>
      <TvScreen />
    </main>
  );
}
