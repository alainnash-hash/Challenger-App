import Image from "next/image";

export function PagePlaceholder({ title, session }: { title: string; session: number }) {
  return (
    <>
      <div className="page-heading">
        <Image
          src="/ahp-logo.png"
          alt="Asset Health & Performance"
          width={480}
          height={380}
          className="gym-logo"
          unoptimized
          priority
        />
        <h1>{title}</h1>
      </div>
      <p className="placeholder-copy">Coming in Session {session}</p>
    </>
  );
}
