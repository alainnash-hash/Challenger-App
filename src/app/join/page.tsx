import Image from "next/image";

export default function JoinPage() {
  return (
    <main id="main-content" className="standalone-content" tabIndex={-1}>
      <Image
        src="/ahp-logo.png"
        alt="Asset Health & Performance"
        width={480}
        height={380}
        className="join-logo"
        unoptimized
        priority
      />
      <h1>AHP Rewards</h1>
      <p className="placeholder-copy">Sign in coming in Session 2</p>
    </main>
  );
}
