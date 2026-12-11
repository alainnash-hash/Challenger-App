import { NextResponse, type NextRequest } from "next/server";
import { buildCsp } from "@/lib/security/csp";
import { updateSession } from "@/lib/supabase/proxy";

// Pages that read the signed-in member get their session refreshed first. Rewards and Community were missing from
// this list, so a member opening them with an expired token had it refreshed over the network inside the page, on every visit.
const sessionPath = /^\/(?:|missions|rewards|community|prizes|join|account|you|recovery|recipes(?:\/.*)?|auth(?:\/.*)?)$/;
// The member tabs: signed out, they go to the welcome splash to sign in (Home since 7 Dec; the other tabs since the QA of
// 11 Dec, which found them saying "Link your gym membership" to someone who wasn't signed in at all).
const memberTab = /^\/(?:|missions|rewards|community|prizes|you)$/;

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
    // Signed out, Home is the welcome splash (Nash, 7 Dec), redirected here so no part of Home ever shows; so are the tabs.
    response = await updateSession(request, forward, memberTab.test(request.nextUrl.pathname) ? { signedOutTo: "/join" } : {});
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
