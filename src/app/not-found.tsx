import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";

export const metadata: Metadata = { title: "Page not found" };

// Any address the app doesn't have (QA, 11 Dec). Next's built-in 404 page brings its own inline <style>, which the
// style policy blocks (src/lib/security/csp.ts), so it showed unstyled with a console error. This one uses only the
// app's stylesheet, and offers the way back.
export default function NotFound() {
  return (
    <main id="main-content" className="standalone-content not-found" tabIndex={-1}>
      <Image className="not-found-mark" src="/welcome/mark.png" alt="Asset Health & Performance" width={218} height={249} />
      <h1>Page not found</h1>
      <p className="placeholder-copy">This page doesn’t exist, or it has moved.</p>
      <Link className="not-found-home" href="/" prefetch={false}>Back to Home</Link>
    </main>
  );
}
