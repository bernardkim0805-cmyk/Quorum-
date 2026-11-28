import path from "node:path";
import type { NextConfig } from "next";

// The app imports the shared contracts from ../../../../types.ts and ../contracts.ts,
// so the bundler root is the repo root, four levels up from this folder.
const repoRoot = path.resolve(process.cwd(), "../../../..");

const nextConfig: NextConfig = {
  // keep the dev badge off the projector during live demos
  devIndicators: false,
  output: "standalone",
  cacheComponents: true,
  partialPrefetching: true,
  outputFileTracingRoot: repoRoot,
  turbopack: {
    root: repoRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
