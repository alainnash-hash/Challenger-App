import Image from "next/image";

// A member's face wherever members see each other (Nash, 7 Dec): their profile photo, else the initial. Decoration
// next to a name that is always written out, so the photo's alt is empty and the whole thing is hidden from screen
// readers. The photo comes through the app's own route (it checks the viewer), so it is never optimised elsewhere.
export function Face({ initial, src, className, colour, small }: {
  initial: string; src?: string | null; className: string; colour?: string; small?: boolean;
}) {
  return (
    <span className={className} data-colour={colour} data-small={small || undefined} data-photo={src ? "" : undefined} aria-hidden="true">
      {src ? <Image className="face-photo" src={src} alt="" width={128} height={128} unoptimized /> : initial}
    </span>
  );
}
