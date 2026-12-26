// S3 Calibration log (verdict change 6). Owner: content builder. Built from the committed example runs, so it works while
// the backend sleeps. How to read it and the simulation-only runs sit behind sheets.
import type { Metadata } from 'next';
import Link from 'next/link';
import { CalibrationTable } from '@/components/CalibrationTable';
import { examples } from '@/components/examples';
import { isPlaceholder } from '@/components/numbers';
import { SheetButton } from '@/components/ui/Sheet';
import '../examples/pages.css';

export const metadata: Metadata = { title: 'Calibration log' };

export default function Calibration() {
  const all = examples();
  const simOnly = all.filter((e) => !e.run.published);
  return (
    <main className="story" data-tone="pink">
      <h1 className="mega">Forecast vs real.</h1>
      <CalibrationTable items={all} />
      <div className="c-row">
        <SheetButton title="How to read it">
          <p>
            Each forecast was frozen on our server, with a timestamp and the page&apos;s fingerprint, before any visitor arrived. Then real people decided.
          </p>
          <p>
            <strong>Picked the winner?</strong> Yes or no once real visitors make one version the clear winner, at a 95% chance. Until then, too early.
          </p>
          <p>
            <strong>Level</strong> compares the simulated join rate with the real one. &quot;Ran hot&quot; means simulated people were keener than real visitors,
            the usual direction. We say it only when the simulated number falls outside the real range.
          </p>
          <p>Under 50 real visitors per version we show counts, not rates. Rankings tend to hold up better than levels.</p>
        </SheetButton>
        {simOnly.length > 0 && (
          <SheetButton label="Simulation only" title="Runs that never went live">
            <p>No real result, so no row.</p>
            <ul>
              {simOnly.map(({ slug, run }) => (
                <li key={slug}>
                  <Link href={`/examples/${slug}/`}>{run.variants?.A.copy.productName ?? slug}</Link>
                  {isPlaceholder(run) && ' (placeholder)'}
                </li>
              ))}
            </ul>
          </SheetButton>
        )}
      </div>
      <p className="honest" style={{ marginTop: 'var(--s-6)' }}>
        Simulated people are not real people.
      </p>
    </main>
  );
}
