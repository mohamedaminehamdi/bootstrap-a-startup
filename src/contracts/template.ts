// Page template contract. Owner: architect. The simulated page and the live page render from the SAME Copy and
// show the same fingerprint. templates/ (UI builder) renders it in React for the studio preview and the pages site;
// pageAsText() below is what simulated people read. The server re-checks every rule here in SQL (the RPC is public).
import { z } from 'zod';
import { fingerprint as fp, fingerprintInput as fpInput, shortFingerprint } from '../../skills/shared/fingerprint.mjs';
import { APP } from '../config/app';

// No eval in zod (deploy prep): its JIT probe runs `new Function` when the first object schema is built, which the strict
// CSP on both sites reports as a violation. Every zod user imports this module first (run, api, skills, events, engine).
z.config({ jitless: true });

/** Bump `version` whenever FIXED_COPY or the page layout changes. Freeze before the first real page goes live (30 Dec). */
export const TEMPLATE = { id: 'waitlist', version: 1 } as const;

/** Inclusive character limits for every field a publisher fills. Everything else on the page is fixed template text. */
export const LIMITS = {
  productName: [2, 40],
  headline: [10, 90],
  subhead: [10, 200],
  benefit: [5, 120],
  audience: [5, 120],
  /** Optional planned price, e.g. "$9 a month". "" = none. Never a pre-order or a price button. */
  price: [0, 40],
  /** Exactly 3 benefits. */
  benefits: 3,
  /** UTF-8 bytes of JSON.stringify(copy). */
  totalBytes: 8 * 1024,
} as const;

// Plain text only, so a test page cannot be turned into a phishing page. The SQL side mirrors these rules;
// DENY_SAMPLES is the shared test vector both sides must agree on.
export const TEXT_RULES: { re: RegExp; message: string }[] = [
  { re: /[\u0000-\u001f\u007f]/, message: 'Use one line of plain text.' },
  { re: /[<>]|&[a-z#0-9]+;/i, message: 'Markup is not allowed.' },
  { re: /@/, message: 'Email addresses are not allowed.' },
  // No spaces around the dot: "for stylists. AI does the rest" must pass.
  { re: /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|io|ai|app|co|dev|xyz|me|ly|info|biz|shop)\b)/i, message: 'Links are not allowed.' },
  { re: /\b(dot|d0t)\s*(com|net|org|io|ai|app|co)\b|[[(]\s*(\.|dot)\s*[\])]/i, message: 'Links are not allowed.' },
  { re: /(\d[\s().-]?){7,}/, message: 'Long runs of digits are not allowed.' },
  {
    re: /\b(password|passcode|log ?in|sign ?in|wallet|seed phrase|private key|verify (your )?account|bank (details|account)|card number|cvv|ssn|social security)\b/i,
    message: 'This wording is not allowed on test pages.',
  },
  {
    re: /\b(validated|proven|guaranteed?|risk[- ]free|number one|certified|official|world'?s (first|best|only)|the (first|only))\b|(^|\W)#1\b/i,
    message: 'Claims like this are not allowed on test pages.',
  },
];

export function plainTextProblem(s: string): string | null {
  for (const { re, message } of TEXT_RULES) if (re.test(s)) return message;
  return null;
}

/** Strings the server must reject / accept exactly like plainTextProblem does. */
export const DENY_SAMPLES = {
  reject: [
    'Visit example.com today',
    'see example dot com',
    'mail me at a@b.co',
    'call 555 123 4567',
    'Enter your password',
    'Connect your wallet',
    '<b>bold</b>',
    'The only tool you need', // copy-lint-ok: a vector the deny-list must reject
    'Proven to double sales', // copy-lint-ok
    'line one\nline two',
  ],
  allow: [
    'Planned price: $9 a month',
    'Built for clinics with 2 to 20 staff',
    'Fewer no-shows, less phone time',
    'Made for stylists. AI does the reminders.',
    'Ready in 2027',
  ],
} as const;

const field = ([min, max]: readonly [number, number]) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .superRefine((s, ctx) => {
      const problem = plainTextProblem(s);
      if (problem) ctx.addIssue({ code: 'custom', message: problem });
    });

/** The fields a publisher (or the launch-kit prompt) writes. Parse before fingerprinting: the hash covers the trimmed text. */
export const CopySchema = z
  .object({
    productName: field(LIMITS.productName),
    headline: field(LIMITS.headline),
    subhead: field(LIMITS.subhead),
    benefits: z.array(field(LIMITS.benefit)).length(LIMITS.benefits),
    audience: field(LIMITS.audience),
    price: field(LIMITS.price),
  })
  .strict()
  .refine((c) => new TextEncoder().encode(JSON.stringify(c)).length <= LIMITS.totalBytes, {
    message: `Page copy must be under ${LIMITS.totalBytes} bytes.`,
  });
export type Copy = z.infer<typeof CopySchema>;
/** Editable field paths, used by suggested edits ("benefits.1"). */
export const COPY_FIELDS = ['productName', 'headline', 'subhead', 'benefits.0', 'benefits.1', 'benefits.2', 'audience', 'price'] as const;
export const CopyFieldSchema = z.enum(COPY_FIELDS);
export type CopyField = z.infer<typeof CopyFieldSchema>;

export const VariantIdSchema = z.enum(['A', 'B']);
export type VariantId = z.infer<typeof VariantIdSchema>;

/** Lowercase hex sha256 of fingerprintInput(TEMPLATE, copy). People see shortFingerprint() = first 8 characters. */
export const FingerprintSchema = z.string().regex(/^[0-9a-f]{64}$/);
export type Fingerprint = z.infer<typeof FingerprintSchema>;

export const fingerprintInput = (copy: Copy) => fpInput(TEMPLATE, copy);
export const fingerprint = (copy: Copy): Promise<Fingerprint> => fp(TEMPLATE, copy);
export { shortFingerprint };

/** Fixed template text. Publishers cannot change or remove it. {date} = the page's end date, {app} = APP.name. */
export const FIXED_COPY = {
  notBuiltTitle: 'Not built yet.',
  notBuiltBody: 'This page tests an idea before anyone builds it. Joining the waitlist only counts your interest. No payment, no spam.',
  consent: 'Nobody will email you. We keep only a scrambled copy of your email to count you once, and delete it when this test ends.',
  consentBox: 'I agree to the above',
  emailLabel: 'Your email',
  button: 'Join the waitlist',
  audienceLabel: "Who it's for:",
  priceLabel: 'Planned price:',
  footer: 'Test page made with {app}. Ends {date}. Fingerprint {fingerprint}.',
  report: 'Report this page',
  thanks: 'Thanks. Nothing was charged and nothing else will happen. This product does not exist yet.',
  ended: 'Test ended {date}. The waitlist is closed and the scrambled emails are deleted.',
  resting: 'This test is resting. Try again later.',
  unavailable: 'This test page is not available.',
} as const;

export const fillFixed = (s: string, v: { date: string; fingerprint: string }) =>
  s.replace('{app}', APP.name).replace('{date}', v.date).replace('{fingerprint}', shortFingerprint(v.fingerprint));

/** The whole live page as plain text: exactly what a simulated person "opened from a link" (amendment fix 2). */
export function pageAsText(copy: Copy, v: { endsOn: string; fingerprint: string }): string {
  return [
    `${FIXED_COPY.notBuiltTitle} ${FIXED_COPY.notBuiltBody}`,
    copy.productName,
    copy.headline,
    copy.subhead,
    ...copy.benefits.map((b) => `- ${b}`),
    `${FIXED_COPY.audienceLabel} ${copy.audience}`,
    ...(copy.price ? [`${FIXED_COPY.priceLabel} ${copy.price}`] : []),
    `[${FIXED_COPY.emailLabel}] [ ] ${FIXED_COPY.consentBox}: ${FIXED_COPY.consent} [${FIXED_COPY.button}]`,
    `${fillFixed(FIXED_COPY.footer, { date: v.endsOn, fingerprint: v.fingerprint })} ${FIXED_COPY.report}`,
  ].join('\n');
}

/** A valid Copy for stubs, previews and the fingerprint test vector. Not a real product. */
export const EXAMPLE_COPY: Copy = {
  productName: 'Chairside',
  headline: 'Stop losing Saturday bookings to no-shows',
  subhead: 'Reminders and a small hold fee for independent hair stylists, set up in ten minutes.',
  benefits: ['Clients confirm by text in one tap', 'A no-show pays the hold fee, not you', 'Works with the booking book you already use'],
  audience: 'Independent hair stylists who rent a chair',
  price: '$9 a month',
};
