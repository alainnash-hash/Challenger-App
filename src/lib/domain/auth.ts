import { z } from "zod";

export const signInEmailSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
}).strict();

// The code the hosted project emails is 6 digits (Nash, 7 Dec: "shorted the email code to like just 6 digits";
// Supabase Auth otp_length, set in the dashboard to match). The sign-in screen shows one box per digit.
// The server still accepts 6 to 8, so a change of length on Supabase's side can't
// lock anyone out; only the boxes would need changing.
export const SIGN_IN_CODE_LENGTH = 6;

export const signInCodeSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  // 6 to 8 digits: the hosted project sends 6 (Supabase Auth otp_length).
  code: z.string().regex(/^\d{6,8}$/),
}).strict();

export const callbackCodeSchema = z.string().min(1).max(2048);

export const authSiteSchema = z.string().trim().pipe(z.url()).refine((value) => {
  try {
    const url = new URL(value);
    const secure = url.protocol === "https:" ||
      (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
    return secure && url.pathname === "/" && !url.search && !url.hash && !url.username && !url.password;
  } catch { return false; }
}, "Expected an HTTPS site origin, or local HTTP for development.").transform((value) => new URL(value).origin);

export function isSameOriginPost(origin: string | null, expected: string): boolean {
  if (!origin) return false;
  try {
    return new URL(origin).origin === origin && origin === new URL(expected).origin;
  } catch {
    return false;
  }
}
