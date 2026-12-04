import { NextResponse, type NextRequest } from "next/server";
import { buildCsp } from "@/lib/security/csp";
import { updateSession } from "@/lib/supabase/proxy";

// Pages that read the signed-in member get their session refreshed first.
const sessionPath = /^\/(?:|missions|join|account|you|recipes(?:\/.*)?|auth(?:\/.*)?)$/;

export async function proxy(request: NextRequest) {
  // A fresh nonce per request; Next.js reads it from the forwarded policy and
  // applies it to its own scripts, so every page is rendered per request.
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = buildCsp({
    nonce,
    dev: process.env.NODE_ENV === "development",
    https: request.nextUrl.protocol === "https:",
  });
  const forward = { "x-nonce": nonce, "Content-Security-Policy": policy };

  let response: NextResponse;
  if (sessionPath.test(request.nextUrl.pathname)) {
    response = await updateSession(request, forward);
  } else {
    const headers = new Headers(request.headers);
    Object.entries(forward).forEach(([name, value]) => headers.set(name, value));
    response = NextResponse.next({ request: { headers } });
  }
  response.headers.set("Content-Security-Policy", policy);
  return response;
}

// Pages and auth routes. API routes and static files get the fixed headers in next.config.ts.
export const config = {
  matcher: ["/((?!api/|_next/static|_next/image|.*\\.(?:png|svg|ico|js|webmanifest|woff2)$).*)"],
};
