// Studio root layout. Owner: foundation builder (the CSP lines: security). Static export: no server code, no third-party scripts or fonts.
// Fonts are self-hosted from the pinned @fontsource-variable packages (OFL-1.1), bundled at build time.
import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { APP } from '@/config/app';
import { STUDIO_ENV } from '@/config/studio-env';
import { API_ORIGIN } from '@/llm';
import { sticker } from '@/components/ui/Sticker';
import './globals.css';

// CSP for the static export (owner: security). Production builds only: next dev needs eval and its HMR socket, so dev
// has no meta CSP (never ship a dev build). No third-party origin: only our files, the model API and the Data API.
// script-src: scripts/csp-hash.mjs (after next build) adds the sha256 of each page's inline scripts (Next's RSC payload)
// to this meta, per page. No 'unsafe-inline' for scripts. The host also sends a CSP header with frame-ancestors 'none',
// which a meta tag cannot set (docs/DEPLOY.md).
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'", // React writes style attributes (style={...}) into the HTML; hashes cannot cover attributes
  "img-src 'self'",
  "font-src 'self'",
  `connect-src 'self' ${API_ORIGIN}${STUDIO_ENV.dataApiUrl ? ` ${new URL(STUDIO_ENV.dataApiUrl).origin}` : ''}`,
  "base-uri 'none'",
  "form-action 'none'",
  "object-src 'none'",
].join('; ');

const display = localFont({
  src: '../../node_modules/@fontsource-variable/big-shoulders-display/files/big-shoulders-display-latin-wght-normal.woff2',
  weight: '100 900',
  variable: '--font-display',
  display: 'swap',
});
const body = localFont({
  src: [
    { path: '../../node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2', style: 'normal' },
    { path: '../../node_modules/@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-italic.woff2', style: 'italic' },
  ],
  weight: '200 800',
  variable: '--font-body',
  display: 'swap',
});

export const metadata: Metadata = {
  title: { default: `${APP.name}: rehearse your launch`, template: `%s | ${APP.name}` },
  description: APP.tagline,
  referrer: 'no-referrer',
};
export const viewport: Viewport = { themeColor: '#FFE14A', width: 'device-width', initialScale: 1 };

const NAV = [
  { href: '/examples/', label: 'Examples' },
  { href: '/calibration/', label: 'Calibration' },
  { href: '/runs/', label: 'My runs' },
];

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${body.variable}`}>
      <head>{process.env.NODE_ENV === 'production' && <meta httpEquiv="Content-Security-Policy" content={CSP} />}</head>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <header className="site-head">
          <Link href="/" className="logo" aria-label={`${APP.name} home`}>
            <i aria-hidden="true">
              <b />
              <b />
              <b />
            </i>
            {APP.name}
          </Link>
          <nav className="site-nav" aria-label="Main">
            <ul>
              {NAV.map((n) => (
                <li key={n.href}>
                  <Link href={n.href}>{n.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
          {/* A full load: from inside the studio a client navigation would keep the mounted run and ignore ?practice=1. */}
          <a href="/studio/?practice=1" className={sticker('white', 'sm')}>
            Practice
          </a>
        </header>
        <div id="main" tabIndex={-1}>
          {children}
        </div>
        <footer className="site-foot">
          <p>Every forecast is frozen before real visitors arrive.</p>
          <Link href="/about/">About</Link>
          <Link href="/privacy/">Privacy</Link>
          <Link href="/about/#licences">MIT licence</Link>
        </footer>
      </body>
    </html>
  );
}
