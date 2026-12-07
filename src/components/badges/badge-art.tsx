import Image from "next/image";
import { badgeImage, type BadgeId } from "@/lib/domain/badges";

// A badge's artwork (public/badges). Decorative: the name is always written next to it. Not earned: dimmed.
export function BadgeArt({ id, size, locked = false, className }: { id: BadgeId; size: number; locked?: boolean; className?: string }) {
  return (
    <Image className={`badge-art${className ? ` ${className}` : ""}`} data-locked={locked || undefined} src={badgeImage(id)} alt="" width={192} height={192} unoptimized
      style={{ width: size, height: size }} />
  );
}
