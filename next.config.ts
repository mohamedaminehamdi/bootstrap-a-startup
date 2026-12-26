// Studio: a static export (no SSR, no route handlers, no src/app/api). Owner: architect.
// With output 'export', distDir IS the static site: dist/studio (dist-<PORT>/studio when PORT is set, so parallel
// builders' `npm run dev` / `npm run check` runs never share a folder). The pages site builds next to it in dist/pages.
import type { NextConfig } from 'next';

const port = process.env.PORT;

const config: NextConfig = {
  output: 'export',
  distDir: `${port ? `dist-${port}` : 'dist'}/studio`,
  trailingSlash: true,
  images: { unoptimized: true },
  poweredByHeader: false,
  reactStrictMode: true,
  ...(process.env.DEV_HOST ? { allowedDevOrigins: [process.env.DEV_HOST] } : {}), // phone testing on the LAN, dev only
  devIndicators: false, // keeps the dev badge out of e2e screenshots; dev only
  // `npm run lint` runs tsc over every folder; skip the second type check inside next build.
  typescript: { ignoreBuildErrors: true },
};

export default config;
