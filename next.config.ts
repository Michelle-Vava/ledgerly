import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  async redirects() {
    return [
      // The overview dashboard arrives with reports; until then, start at accounts.
      // Not permanent, so browsers don't cache it once "/" gets its own page.
      { source: "/", destination: "/accounts", permanent: false },
    ];
  },
  partialPrefetching: true,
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
