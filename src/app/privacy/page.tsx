// Privacy page (spec §8, amendment fix 4): four big lines, the facts behind each one's sheet. Owner: content builder.
// The pages site has its own privacy page; the facts must match db/migrations and pages-site/src/Privacy.tsx.
import type { Metadata } from 'next';
import Link from 'next/link';
import { APP, RUN_LIMITS } from '@/config/app';
import { RULES } from '@/contracts/api';
import { SheetButton } from '@/components/ui/Sheet';
import '../examples/pages.css';

export const metadata: Metadata = { title: 'Privacy' };

export default function Privacy() {
  return (
    <main className="story" data-tone="ink">
      <h1 className="mega">Privacy.</h1>
      <ul className="priv-list">
        <li>
          <strong>Your key stays in this browser.</strong>
          <SheetButton size="sm" title="Your Anthropic key">
            <p>
              It is sent only to Anthropic&apos;s API, straight from this page, and never to our servers, our logs, a prompt, a saved run or the test pages. By
              default it lasts until you close the tab. If you tick &quot;Remember on this device&quot;, it is kept in this browser for{' '}
              {RUN_LIMITS.keyMemoryDays} days. &quot;Forget key&quot; removes it at once.
            </p>
          </SheetButton>
        </li>
        <li>
          <strong>So do your runs.</strong>
          <SheetButton size="sm" title="Your runs">
            <p>
              Idea, research, crowd and results are saved in this browser only, so a reload can resume. Delete them in <Link href="/runs/">My runs</Link>. Your
              idea goes to Anthropic as part of the model calls, under your own account&apos;s terms.
            </p>
            <p>
              Publishing sends our server the two page versions, their fingerprints and the frozen forecast, nothing else from your run. You get a private stats
              link once; we keep only a scrambled copy of its secret, so we cannot recover it for you.
            </p>
          </SheetButton>
        </li>
        <li>
          <strong>Test pages keep no emails.</strong>
          <SheetButton size="sm" title="If you visit a test page">
            <p>
              The page keeps a random visitor id in your browser so you see the same version each time. Our server counts views and sign-ups per version, per
              share link and per day. It never shows anyone your email.
            </p>
            <p>
              If you join a waitlist, nobody will email you. We keep only a scrambled copy of your email (a salted hash) to count you once, and delete it when
              the test ends: {RULES.strangerDays} days after the page goes live, or earlier if its owner takes it down. Counts stay; they hold no personal data.
            </p>
            <p>Our tables do not hold IP addresses. AWS, which hosts both sites, may keep short-lived access logs under its own terms.</p>
          </SheetButton>
        </li>
        <li>
          <strong>No ads, no trackers.</strong>
          <SheetButton size="sm" title="Who holds it">
            <p>
              The {APP.name} project runs the database on AWS. There are no ads, no analytics, no third-party scripts and no fonts loaded from anywhere else.
              To report a test page, use &quot;Report this page&quot; at its foot.
            </p>
          </SheetButton>
        </li>
      </ul>
      <p className="honest">Written 21 Dec 2026. Simulated people are not real people.</p>
    </main>
  );
}
