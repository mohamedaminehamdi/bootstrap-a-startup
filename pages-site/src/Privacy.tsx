// Privacy page of the pages site (spec §8: who holds the data, what is kept, for how long, how to remove it) and the footer
// every pages-site page carries. Owner: content builder (was the server builder's). Facts must match db/migrations and the studio's /privacy page.
import type { ReactNode } from 'react';
import { APP } from '../../src/config/app';
import { RULES } from '../../src/contracts/api';
import { formatDate } from './lib';

/** The footer under every pages-site page, the live test page included (below the template, which allows no links). */
export function SiteFoot() {
  return (
    <footer className="site-foot">
      <span>Test pages made with {APP.name}.</span> <a href="/privacy/">Privacy</a>
    </footer>
  );
}

const LINES: { line: string; facts: ReactNode }[] = [
  {
    line: 'A random id, no IP address.',
    facts: (
      <p>
        The page keeps a random visitor id in your browser, so you see the same version each time. Our server stores that id with the version you saw, the
        share link you came from and the time, to count views per version and to spot bots. It does not store your IP address.
      </p>
    ),
  },
  {
    line: 'Nobody will email you.',
    facts: (
      <p>
        If you join a waitlist we keep only a scrambled copy of your email (a salted hash) to count you once, never the email itself, and we never show it to
        anyone, the page owner included. The scrambled copy is deleted when the test ends: {RULES.strangerDays} days after the page went live, earlier if
        its owner takes it down, and by {formatDate(RULES.showcaseLatestEnd)} at the latest. Counts stay; they hold no email.
      </p>
    ),
  },
  {
    line: 'Reports stay with the page.',
    facts: <p>If you report a page, we keep the reason, the details you typed and your random visitor id with the page, so the admin can review it.</p>,
  },
  {
    line: 'Clear site data to remove it.',
    facts: (
      <p>
        Clearing this site&apos;s data in your browser removes the visitor id. Your scrambled email goes on its own when the test ends; there is no remove
        link, because we never kept the email itself. Visitor ids, counts and reports stay with the page&apos;s numbers and hold no email or IP address.
      </p>
    ),
  },
];

export function Privacy() {
  return (
    <>
      <main className="site">
        <p className="site-kicker">
          <span className="tag tag-lg">{APP.name}</span>
        </p>
        <h1>Privacy</h1>
        {LINES.map((l) => (
          <details key={l.line} className="site-details">
            <summary>{l.line}</summary>
            <div className="site-card">{l.facts}</div>
          </details>
        ))}
        <p className="site-small">
          The {APP.name} project runs this site and its database on AWS, which may keep short-lived access logs under its own terms. No ads, no analytics, no
          cookies, no scripts or fonts from anywhere else. Facts last changed Tue 22 Dec 2026.
        </p>
      </main>
      <SiteFoot />
    </>
  );
}
