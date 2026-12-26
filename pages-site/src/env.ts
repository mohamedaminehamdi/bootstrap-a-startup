/// <reference types="vite/client" />
// Build-time settings for the pages site. In dev the RPC shim serves this site, so the backend is the same origin ('').
export const PAGES_ENV = {
  dataApiUrl: import.meta.env.VITE_DATA_API_URL ?? '',
  publishableKey: import.meta.env.VITE_PUBLISHABLE_KEY ?? 'hpk_v1.local',
};
