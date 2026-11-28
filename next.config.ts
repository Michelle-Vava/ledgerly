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
