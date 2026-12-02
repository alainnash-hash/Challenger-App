import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The health route uses the brief's force-dynamic route configuration.
  cacheComponents: false,
  partialPrefetching: false,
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
