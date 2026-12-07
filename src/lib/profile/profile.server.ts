import "server-only";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import type { MyProfile } from "@/components/you/profile-header";
import { avatarSrc } from "./avatar";

// The member's own profile for the top of You: the name others see, their own nickname, and their photo's address.
// null when not linked or when it can't be read (You then shows the plain heading).
const profileSchema = z.object({ name: z.string().min(1).max(40), nickname: z.string().max(40).nullable(), avatar: z.uuid().nullable() });

export async function loadMyProfile(): Promise<MyProfile | null> {
  try {
    const client = await createClient();
    const { data, error } = await client.rpc("my_profile");
    if (error || !data) return null;
    const parsed = profileSchema.safeParse(data);
    if (!parsed.success) return null;
    return { name: parsed.data.name, nickname: parsed.data.nickname, avatar: avatarSrc(parsed.data.avatar) ?? null };
  } catch {
    return null;
  }
}
