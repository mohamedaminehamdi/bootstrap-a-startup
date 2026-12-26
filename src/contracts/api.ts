// SQL RPC contract: browser <-> Gen 3 Data API (POST <base>/rest/rpc/<fn>, header `apikey: <publishable key>`).
// Owner: architect; the server builder implements each function in db/migrations and the dev shim serves the same route.
// Conventions:
//   - Request body = JSON object whose keys are the SQL argument names (p_snake_case). Result = ONE jsonb value, camelCase keys.
//   - Public functions live in schema public, are `security invoker`, `set search_path = ''`, and call a `security definer`
//     twin in schema private (not served by /rest/rpc). anon has execute on both and NO table grants. RLS is on for every table.
//   - Errors: `raise exception using errcode = 'P0001', message = '<RpcErrorCode>', detail = '<plain words>'`.
//     The Data API answers 400 with {code, message, details, hint}; the client maps it to RpcError.
//   - No request to the backend ever carries x-api-key or authorization (key-leak test). The publishable key is public.
//   - The server re-checks everything here (the RPC is public). These zod schemas are the client side of the same rules.
import { z } from 'zod';
import { ForecastDraftSchema } from './run';
import { CopySchema, FingerprintSchema, VariantIdSchema } from './template';

/** Expiry and abuse rules. SQL mirrors these numbers; the server builder's tests check behaviour against them. */
export const RULES = {
  /** A stranger's page runs this long from approval (pending pages are not live). */
  strangerDays: 14,
  /** Pending pages not approved within this many days are deleted. */
  pendingDays: 7,
  /** Stranger publishing turns off at the start of Thu 14 Jan 2027, Pacific time. */
  strangerPublishUntil: '2027-01-14T08:00:00Z',
  /** Showcase pages (admin token) may run until the end of Fri 12 Feb 2027, Pacific time. Default: strangerDays. */
  showcaseLatestEnd: '2027-02-13T07:59:59Z',
  /** Global publishes per hour (pending included). */
  publishPerHour: 60,
  /** Pending + live stranger pages at once. Showcase pages skip this cap. */
  strangerLiveCap: 20,
  /** Views counted per page per minute; beyond this they are stored as flagged. */
  viewsPerPagePerMinute: 120,
  signupsPerPagePerMinute: 20,
  signupsPerPage: 500,
  /** A sign-up counts only if the same visitor id opened the page at least this long before, by the server clock. */
  joinMinSeconds: 5,
  /** Distinct visitor ids reporting a stranger page before it is hidden. Showcase pages go to admin review instead. */
  reportsToHide: 3,
} as const;

/** Error codes in `message`. `details` carries plain words safe to show. */
export const RPC_ERRORS = [
  'bad-request', // an argument failed a check
  'invalid-copy', // details: "<field>: <problem>"
  'fingerprint-mismatch', // server-computed fingerprint differs from forecast.fingerprints
  'template-version', // not the current template version
  'publishing-closed', // kill switch, or past strangerPublishUntil
  'rate-limited',
  'cap-reached',
  'not-found', // unknown slug, or a pending/hidden page to a non-owner
  'not-allowed', // wrong owner or admin token
  'not-live', // join/report on a page that is not live
  'invalid-email',
] as const;
export type RpcErrorCode = (typeof RPC_ERRORS)[number] | 'unreachable' | 'resting' | 'unknown';

const slug = z.string().regex(/^[a-z0-9-]{3,40}$/);
const token = z.string().regex(/^[A-Za-z0-9_-]{32,128}$/);
/** Random id kept in the visitor's localStorage on the pages site. Not personal data. */
const visitorId = z.string().regex(/^[A-Za-z0-9_-]{16,64}$/);
/** Share-link tag (?s=friends). Unknown or missing -> "direct". */
const source = z.string().regex(/^[a-z0-9-]{1,20}$/);
const isoDate = z.iso.datetime({ offset: true });
const count = z.number().int().nonnegative();
const status = z.enum(['pending', 'live', 'ended', 'taken-down', 'hidden']);
const counts = z.object({ views: count, signups: count }).strict();
const ok = z.object({ ok: z.literal(true) }).strict();

/** Frozen forecast as stored: the draft plus the server's id and clock. */
export const FrozenForecastSchema = ForecastDraftSchema.extend({ id: z.uuid(), frozenAt: isoDate }).strict();

/** Aggregates only. Never emails or hashes. */
export const PageStatsSchema = z
  .object({
    slug,
    status,
    showcase: z.boolean(),
    title: z.string(),
    publishedAt: isoDate,
    approvedAt: isoDate.nullable(),
    expiresAt: isoDate.nullable(),
    endedAt: isoDate.nullable(),
    forecast: FrozenForecastSchema,
    variants: z.object({ A: counts, B: counts }).strict(),
    bySource: z.array(z.object({ source, variant: VariantIdSchema }).extend(counts.shape).strict()),
    byDay: z.array(z.object({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), variant: VariantIdSchema }).extend(counts.shape).strict()),
    /** Excluded from the counts above. */
    flagged: counts,
    voided: counts,
    reports: count,
  })
  .strict();
export type PageStats = z.infer<typeof PageStatsSchema>;

export const RPC = {
  /** Freezes the forecast FIRST (frozen_at = server clock), then stores the page. Strangers start pending; the admin token
   *  publishes a showcase page live at once (and may pick the slug and an end date up to RULES.showcaseLatestEnd).
   *  The owner token is generated by the server, returned ONCE, and only its sha256 is stored. Also stores a per-page random
   *  salt for email hashes. */
  publish_page: {
    args: z
      .object({
        p_title: z.string().trim().min(3).max(80),
        p_copy_a: CopySchema,
        p_copy_b: CopySchema,
        p_template_version: z.number().int().positive(),
        p_forecast: ForecastDraftSchema,
        p_admin_token: token.nullable().default(null),
        p_slug: slug.nullable().default(null),
        p_ends_at: isoDate.nullable().default(null),
      })
      .strict(),
    result: z
      .object({
        slug,
        status: z.enum(['pending', 'live']),
        ownerToken: token,
        forecast: z.object({ id: z.uuid(), frozenAt: isoDate }).strict(),
        publishedAt: isoDate,
        expiresAt: isoDate.nullable(),
      })
      .strict(),
  },
  /** Admin: pending -> live; expires_at = now() + RULES.strangerDays. */
  approve_page: {
    args: z.object({ p_admin_token: token, p_slug: slug }).strict(),
    result: z.object({ slug, status: z.literal('live'), expiresAt: isoDate }).strict(),
  },
  /** One call per page load. Assigns A or B at random on a visitor's first view (sticky), records the view with the server
   *  clock (flagged past the per-minute cap). p_owner = true (the owner's device) returns the page without counting. */
  open_page: {
    args: z.object({ p_slug: slug, p_visitor_id: visitorId, p_source: source.default('direct'), p_owner: z.boolean().default(false) }).strict(),
    result: z.discriminatedUnion('status', [
      z.object({ status: z.literal('live'), variant: VariantIdSchema, copy: CopySchema, fingerprint: FingerprintSchema, templateVersion: z.number().int(), expiresAt: isoDate }).strict(),
      /** final: what "Test ended {date}" shows: the page title, the aggregates and the whole frozen forecast (repeats included,
       *  so the page can show the report lines); null when the owner took the page down. */
      z
        .object({
          status: z.literal('ended'),
          endedAt: isoDate,
          final: z
            .object({
              title: z.string(),
              variants: z.object({ A: counts, B: counts }).strict(),
              forecast: ForecastDraftSchema.extend({ frozenAt: isoDate }).strict(),
            })
            .strict()
            .nullable(),
        })
        .strict(),
      /** pending, hidden or unknown: the page says FIXED_COPY.unavailable. */
      z.object({ status: z.literal('unavailable') }).strict(),
    ]),
  },
  /** Stores only sha256(page salt || lower(trim(email))); one per page. Counts only if this visitor opened the page at least
   *  RULES.joinMinSeconds earlier (server clock). Honeypot hits, too-fast, duplicate and over-cap sign-ups still answer ok
   *  (never tell a bot why); over-cap ones are stored as flagged. Hashes are deleted when the page ends; counts stay. */
  join_waitlist: {
    args: z
      .object({ p_slug: slug, p_visitor_id: visitorId, p_email: z.email().max(254), p_consent: z.literal(true), p_honeypot: z.string().max(200).default('') })
      .strict(),
    result: ok,
  },
  /** Owner token (or the admin token). Hash compared, never stored in clear. */
  page_stats: {
    args: z.object({ p_slug: slug, p_token: token }).strict(),
    result: PageStatsSchema,
  },
  /** Owner or admin. Ends the page now and deletes its email hashes. */
  take_down_page: {
    args: z.object({ p_slug: slug, p_token: token }).strict(),
    result: z.object({ slug, status: z.literal('taken-down'), endedAt: isoDate }).strict(),
  },
  /** One report per visitor id per page. RULES.reportsToHide distinct reports hide a stranger page until the admin looks;
   *  showcase pages are only marked for review. */
  report_page: {
    args: z
      .object({
        p_slug: slug,
        p_visitor_id: visitorId,
        p_reason: z.enum(['scam-or-phishing', 'hateful-or-harmful', 'illegal', 'impersonation', 'spam', 'other']),
        p_details: z.string().max(500).default(''),
      })
      .strict(),
    result: ok,
  },
  /** Admin: marks views and sign-ups in [from, to) as voided. They leave the counts and show as "voided". */
  admin_void_window: {
    args: z.object({ p_admin_token: token, p_slug: slug, p_from: isoDate, p_to: isoDate }).strict(),
    result: z.object({ voided: counts }).strict(),
  },
  /** Admin: hide or unhide any page (report review). */
  admin_hide_page: {
    args: z.object({ p_admin_token: token, p_slug: slug, p_hidden: z.boolean() }).strict(),
    result: z.object({ slug, status }).strict(),
  },
  /** Admin: every page with its copy and stats. Approval queue, report review and the calibration snapshot. */
  admin_list_pages: {
    args: z.object({ p_admin_token: token }).strict(),
    result: z.object({ pages: z.array(PageStatsSchema.extend({ copy: z.object({ A: CopySchema, B: CopySchema }).strict() })) }).strict(),
  },
  /** Cheap call for the keep-alive cron and the dev shim check. Also sweeps: deletes email hashes of ended pages and
   *  pending pages older than RULES.pendingDays. */
  ping: {
    args: z.object({}).strict(),
    result: z.object({ ok: z.literal(true), now: isoDate }).strict(),
  },
} as const satisfies Record<string, { args: z.ZodType; result: z.ZodType }>;

export type RpcName = keyof typeof RPC;
export type RpcArgs<N extends RpcName> = z.input<(typeof RPC)[N]['args']>;
export type RpcResult<N extends RpcName> = z.infer<(typeof RPC)[N]['result']>;

