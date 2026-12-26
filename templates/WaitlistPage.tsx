'use client';
// THE page template: the studio preview and the pages site both render this one component, so the simulated page and the live
// page are the same file. Owner: UI builder. Contract (ARCHITECTURE.md):
//   - every publisher field from Copy, plus FIXED_COPY verbatim; the not-built note sits above the fold next to the button
//   - text only (React escapes it); no innerHTML, links, images, logos, counters, countdowns, testimonials or price buttons
//   - the consent box starts unticked; a hidden honeypot field; changing FIXED_COPY or the layout bumps TEMPLATE.version
// DOM order follows pageAsText() (what simulated people read). CSS grid places the note and the form together, next to
// each other on wide screens and right under the subhead on phones. System fonts only: the page makes no extra requests.
import { useId, useState, type FormEvent } from 'react';
import { FIXED_COPY, fillFixed, type Copy } from '../src/contracts/template';
import './waitlist.css';

export type WaitlistPageProps = {
  copy: Copy;
  fingerprint: string;
  /** The end date as people read it, e.g. "Wed 13 Jan 2027". */
  endsOn: string;
  /** preview: the studio shows the page and the form does nothing. live: the pages site. */
  mode: 'preview' | 'live';
  /** live only. Resolve when the server answered ok; throw to show an error line. */
  onJoin?: (email: string, honeypot: string) => Promise<void>;
  onReport?: () => void;
};

export function WaitlistPage({ copy, fingerprint, endsOn, mode, onJoin, onReport }: WaitlistPageProps) {
  const [email, setEmail] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [honeypot, setHoneypot] = useState('');
  const [state, setState] = useState<'open' | 'sending' | 'joined' | 'error'>('open');
  const id = useId();
  const live = mode === 'live';

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!live || !onJoin || !agreed) return;
    setState('sending');
    try {
      await onJoin(email.trim(), honeypot);
      setState('joined');
    } catch {
      setState('error');
    }
  }

  return (
    <article className="wl" data-mode={mode}>
      <div className="wl-grid">
      <p className="wl-note" id={`${id}-note`}>
        <strong>{FIXED_COPY.notBuiltTitle}</strong> {FIXED_COPY.notBuiltBody}
      </p>
      <p className="wl-name">{copy.productName}</p>
      <h1 className="wl-headline" data-long={copy.headline.length > 55 || undefined}>
        {copy.headline}
      </h1>
      <p className="wl-subhead">{copy.subhead}</p>
      <ul className="wl-benefits">
        {copy.benefits.map((b, i) => (
          <li key={i}>{b}</li>
        ))}
      </ul>
      <dl className="wl-meta">
        <div>
          <dt>{FIXED_COPY.audienceLabel}</dt>
          <dd>{copy.audience}</dd>
        </div>
        {copy.price && (
          <div>
            <dt>{FIXED_COPY.priceLabel}</dt>
            <dd>{copy.price}</dd>
          </div>
        )}
      </dl>
      {state === 'joined' ? (
        <p className="wl-thanks" role="status">
          {FIXED_COPY.thanks}
        </p>
      ) : (
        <form className="wl-form" onSubmit={submit} noValidate aria-describedby={`${id}-note`}>
          <label className="wl-label" htmlFor={`${id}-email`}>
            {FIXED_COPY.emailLabel}
          </label>
          <div className="wl-row">
            <input
              id={`${id}-email`}
              type="email"
              required
              autoComplete="email"
              inputMode="email"
              value={email}
              disabled={!live}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <label className="wl-hp" aria-hidden="true">
            Leave this empty
            <input tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} />
          </label>
          <p className="wl-consent" id={`${id}-consent`}>
            {FIXED_COPY.consent}
          </p>
          <label className="wl-check">
            <input type="checkbox" checked={agreed} disabled={!live} aria-describedby={`${id}-consent`} onChange={(e) => setAgreed(e.target.checked)} />
            <span>{FIXED_COPY.consentBox}</span>
          </label>
          {/* The box sits before the button, in the order pageAsText() gives simulated people (amendment fix 2). */}
          <div className="wl-row">
            <button type="submit" disabled={!live || !agreed || !email || state === 'sending'}>
              {FIXED_COPY.button}
            </button>
          </div>
          {state === 'error' && (
            <p className="wl-error" role="alert">
              That did not go through. Check the email and try again.
            </p>
          )}
        </form>
      )}
      <footer className="wl-footer">
        <span>{fillFixed(FIXED_COPY.footer, { date: endsOn, fingerprint })}</span>{' '}
        <button type="button" className="wl-link" onClick={onReport} disabled={!onReport}>
          {FIXED_COPY.report}
        </button>
      </footer>
      </div>
    </article>
  );
}
