// The ONE place the product name lives. A rename is the `name` line (then `npm run skills` rewrites the plugin manifest).
// Keep this file free of imports: scripts/build-skills.mjs imports it directly with Node's type stripping.
const name = 'Test Screening';

export const APP = {
  name,
  slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  tagline: 'Rehearse your launch on a simulated crowd, then test it on real people.',
  contributors: `the ${name} contributors`,
  licence: 'MIT',
  /** Prefix for every localStorage / sessionStorage / IndexedDB name the studio writes. */
  storagePrefix: 'ts',
} as const;

// One setting (amendment cuts): 200 simulated people, Sonnet for research and writing, Haiku for the crowd.
export const MODELS = {
  writer: 'claude-sonnet-5-5',
  crowd: 'claude-haiku-5-5',
} as const;

export const RUN_LIMITS = {
  personas: 200,
  /** The first crowd round plus one re-run after fixing. */
  rounds: 2,
  /** Phase A repeats on the final A and B when freezing the forecast. */
  forecastRepeats: 3,
  /** In-flight calls are aborted when the live cost meter passes this. */
  hardStopUsd: 3,
  /** A remembered key expires after this many days. */
  keyMemoryDays: 7,
  /** Grill Me asks at most this many questions before research (it may stop sooner). */
  grillQuestions: 6,
} as const;

/** Each builder's base port. In dev, PORT runs the studio and PORT+100 runs the RPC shim plus the pages site. */
export const PORTS = { architect: 4300, engine: 4301, server: 4302, ui: 4303, integrator: 4304 } as const;
export const SHIM_PORT_OFFSET = 100;
