// Example runs: one sticker card per run, real runs first. Owner: content builder. Static HTML.
import type { Metadata } from 'next';
import Link from 'next/link';
import { examples } from '@/components/examples';
import { isPlaceholder, pct, rangeText, seatState } from '@/components/numbers';
import { Tag } from '@/components/ui/Sticker';
import { pooledRate } from '../../../skills/shared/stats.mjs';
import './pages.css';

export const metadata: Metadata = { title: 'Example runs' };

export default function Examples() {
  return (
    <main className="story" data-tone="violet">
      <h1 className="mega">Watch a run.</h1>
      <ul className="exl-cards">
        {examples().map(({ slug, run }) => {
          const last = run.rounds.at(-1);
          const sim = run.forecast ? pooledRate(run.forecast) : null;
          return (
            <li key={slug}>
              <Link className="exl-card" href={`/examples/${slug}/`}>
                {last && (
                  // The crowd's last round, version A: decoration, the numbers below say the same.
                  <span className="crowd-grid" aria-hidden="true">
                    {run.personas.map((p) => (
                      <span key={p.id} className="crowd-cell">
                        <i className="blob" data-state={seatState(p, last.reactions.find((r) => r.personaId === p.id && r.variant === 'A'))} />
                      </span>
                    ))}
                  </span>
                )}
                <span>
                  <Tag tone={isPlaceholder(run) ? 'white' : 'violet'}>{isPlaceholder(run) ? 'Placeholder data' : 'Real run'}</Tag>
                </span>
                <span className="exl-name">{run.variants?.A.copy.productName ?? slug}</span>
                {sim && (
                  <span className="exl-num">
                    <strong>{pct(sim.mid)}</strong> would join <Tag>Simulated</Tag> {rangeText(sim)}
                  </span>
                )}
                {run.report && <span className="exl-num">Real: {run.report.real.A.visitors + run.report.real.B.visitors} visitors</span>}
              </Link>
            </li>
          );
        })}
      </ul>
      <p className="honest">Simulated people are not real people.</p>
    </main>
  );
}
