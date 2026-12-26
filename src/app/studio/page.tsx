// The studio run (S5-S11). Owner: studio builder. A client-only flow inside the static export; Studio renders the <main>.
import type { Metadata } from 'next';
import { examples } from '@/components/examples';
import { isPlaceholder } from '@/components/numbers';
import { Studio } from '@/components/studio/Studio';
import type { Lead } from '@/components/studio/Stages';

export const metadata: Metadata = { title: 'Test your idea' };

export default function StudioPage() {
  // Practice ends on how a real test ended: the lead example's forecast and report (a few KB, not the whole run).
  const e = examples().find((x) => x.run.report && x.run.forecast);
  const lead: Lead = e
    ? { slug: e.slug, name: e.run.variants?.A.copy.productName ?? e.slug, placeholder: isPlaceholder(e.run), forecast: e.run.forecast!, report: e.run.report! }
    : null;
  return (
    <Studio lead={lead}>
      <noscript>
        <p className="notice">The studio runs in your browser and needs JavaScript. The examples, the calibration log and the about page work without it.</p>
      </noscript>
    </Studio>
  );
}
