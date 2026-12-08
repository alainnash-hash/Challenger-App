import { UserRound } from "lucide-react";
import { loadMyProfile } from "@/lib/profile/profile.server";
import { Face } from "./face";

// The member's own photo in the top bar's You button (Nash, 8 Dec), else the plain icon. The layout streams it in
// behind the icon, so the page never waits for it; a photo change refreshes the layout with it.
export async function MyFace() {
  const avatar = (await loadMyProfile())?.avatar;
  return avatar ? <Face className="profile-link-face" initial="" src={avatar} /> : <UserRound size={20} aria-hidden="true" />;
}
