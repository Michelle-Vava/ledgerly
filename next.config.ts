import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  experimental: {
    serverActions: {
      // Above the 1 MB default for uploads: backups (capped at 50 MB in the
      // restore action) and bank CSVs (capped at 5 MB by the importer). The
      // extra room covers multipart encoding overhead.
      bodySizeLimit: "52mb",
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
