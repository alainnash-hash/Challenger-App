import { z } from "zod";

// A profile photo id as the app's own address for it (never a Storage address); anything that isn't an id: nothing.
export const avatarSrc = (id: string | null | undefined) => (id && z.uuid().safeParse(id).success ? `/api/profile/photo/${id}` : undefined);
