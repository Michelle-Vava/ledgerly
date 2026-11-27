import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  experimental: {
    serverActions: {
      // Bank CSV exports can exceed the 1 MB default. The import page caps
      // files at 5 MB; the extra room covers multipart encoding overhead.
      bodySizeLimit: "6mb",
    },
  },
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
