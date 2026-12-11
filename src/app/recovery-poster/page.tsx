import type { Metadata } from "next";
import Image from "next/image";
import { PrintButton } from "@/components/print-button";

export const metadata: Metadata = { title: "Recovery room QR poster · AHP Rewards" };

// The poster for the recovery room wall (Nash, 11 Dec: one simple static QR). The QR opens /recovery, which logs the
// recovery room for today for whoever is signed in. Print it from here (A4); the image alone is /recovery-qr.png.
export default function RecoveryPosterPage() {
  return (
    <main id="main-content" className="recovery-poster" tabIndex={-1}>
      <div className="recovery-poster-sheet">
        <Image className="recovery-poster-logo" src="/ahp-logo.png" alt="Asset Health & Performance" width={240} height={190} priority />
        <p className="recovery-poster-kicker">Recovery room</p>
        <h1>Used the recovery room? Scan to log it.</h1>
        <div className="recovery-poster-qr">
          {/* eslint-disable-next-line @next/next/no-img-element -- a fixed-size QR code: sharp pixels, no resizing */}
          <img src="/recovery-qr.png" alt="QR code: log the recovery room in AHP Rewards" width={900} height={900} />
        </div>
        <p className="recovery-poster-note">Opens AHP Rewards on your phone. Counts once a day.</p>
      </div>
      <div className="recovery-poster-actions">
        <PrintButton />
        <a href="/recovery-qr.png" download="ahp-recovery-room-qr.png">Download the QR image</a>
      </div>
    </main>
  );
}
