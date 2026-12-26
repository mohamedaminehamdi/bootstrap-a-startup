// Build-time settings for the studio. `npm run dev` sets them to the local RPC shim; Amplify sets them for production.
// Literal process.env.NEXT_PUBLIC_* reads so Next inlines them into the static export.
export const STUDIO_ENV = {
  dataApiUrl: process.env.NEXT_PUBLIC_DATA_API_URL ?? '',
  publishableKey: process.env.NEXT_PUBLIC_PUBLISHABLE_KEY ?? 'hpk_v1.local',
  /** Origin of the pages site, for links to published pages and stats. */
  pagesUrl: process.env.NEXT_PUBLIC_PAGES_URL ?? '',
};
