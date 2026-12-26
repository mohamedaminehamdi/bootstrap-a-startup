// My runs: history in this browser, download run.json, import run.json (also how the Claude Code pack hands over a run).
// Owner: content builder. Every import is schema-checked by parseImportedRun before it is stored (fix 11).
import type { Metadata } from 'next';
import { MyRuns } from '@/components/MyRuns';
import '../examples/pages.css';

export const metadata: Metadata = { title: 'My runs' };

export default function RunsPage() {
  return (
    <main className="story" data-tone="violet">
      <h1 className="mega">My runs.</h1>
      <noscript>
        <p className="c-line">Saved runs live in this browser&apos;s storage, so this page needs JavaScript.</p>
      </noscript>
      <MyRuns />
      <p className="honest">Saved in this browser only. Simulated people are not real people.</p>
    </main>
  );
}
