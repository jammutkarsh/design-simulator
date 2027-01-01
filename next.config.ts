import type { NextConfig } from "next";

/**
 * Deployed on Cloudflare Pages via OpenNext (opennextjs-cloudflare), which
 * builds a Workers bundle — there is no static export and no `out/` directory.
 * The app remains 100% client-side; OpenNext just serves the pages and
 * assets. `NEXT_PUBLIC_BASE_PATH` stays supported for sub-path hosting, but
 * the Pages deployment leaves it empty.
 */
const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const nextConfig: NextConfig = {
  devIndicators: false,
  // OpenNext bundles the .next standalone output into a Workers bundle.
  // Set explicitly so that a plain `npm run build` also produces it — the
  // `opennextjs-cloudflare build --skipNextBuild` step then has everything.
  output: "standalone",
  basePath: basePath || undefined,
  assetPrefix: basePath || undefined,
  // No server-side image optimizer needed — every <img> is a static asset.
  images: { unoptimized: true },
};

export default nextConfig;

import('@opennextjs/cloudflare').then(m => m.initOpenNextCloudflareForDev());
