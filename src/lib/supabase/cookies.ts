// Session and PKCE cookies are read only on the server, so page scripts never
// need them. HttpOnly keeps tokens away from any injected script; Secure keeps
// them off plain HTTP (off only for loopback development and tests).
export function sessionCookieOptions(https: boolean) {
  return { httpOnly: true, secure: https, sameSite: "lax" as const, path: "/" };
}
