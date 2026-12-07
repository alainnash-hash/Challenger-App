import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Names the offline cache after the deploy, so each release replaces the last one's files.
  env: { NEXT_PUBLIC_BUILD_ID: (process.env.VERCEL_GIT_COMMIT_SHA ?? "local").slice(0, 12) },
  // The health route uses the brief's force-dynamic route configuration.
  cacheComponents: false,
  partialPrefetching: false,
  // Going back to a tab seen in the last 30 seconds shows it at once instead of
  // asking the server again (speed, Nash 4 Dec). Every form action redirects,
  // which loads fresh data, so a member never sees their own change late.
  experimental: { staleTimes: { dynamic: 30 } },
  // Fixed headers for every response. Pages also get a per-request policy with a
  // script nonce from src/proxy.ts, which replaces the Content-Security-Policy here.
  // The singlet and the goodies moved to the Rewards tab (Nash, 7 Dec): old /prizes links go there
  // straight from the edge, before any page renders.
  async redirects() {
    return [{ source: "/prizes", destination: "/rewards", permanent: false }];
  },
  async headers() {
    return [{
      // Pictures that change only when we ship a new file: the phone keeps them for a day instead of asking again on every page.
      source: "/:file(ahp-logo.png|ahp-logo-water.png)",
      headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
    }, {
      source: "/:folder(icons|badges|sample|story)/:path*",
      headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=604800" }],
    }, {
      source: "/(.*)",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
      ],
    }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
