import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The health route uses the brief's force-dynamic route configuration.
  cacheComponents: false,
  partialPrefetching: false,
  // No page may be framed: the account page's sign-out form would be clickjackable.
  async headers() {
    return [{
      source: "/(.*)",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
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
