// S1 Home. Owner: foundation builder. One screen: the claim, the idea box, a real run, the crowd peeking up.
// Static HTML; the idea box needs JavaScript (the studio does too), the claim and links do not.
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { APP, RUN_LIMITS } from '@/config/app';
import { HomeIdea } from '@/components/HomeIdea';
import { sticker } from '@/components/ui/Sticker';

const COLOURS = ['var(--violet)', 'var(--pink)', 'var(--orange)', 'var(--sky)', '#fff'];
const wobble = (i: number) => ((i * 37 + 11) % 17) / 17; // decoration only: a fixed spread, the same on every load

export default function Home() {
  return (
    <main className="story home" data-tone="lemon">
      <h1 className="mega">
        <span className="sr">{APP.name}: </span>Screen your idea for {RUN_LIMITS.personas} simulated people.
      </h1>
      <div className="home-row">
        <HomeIdea />
        <Link className={sticker('white')} href="/examples/test-screening/">
          Watch a real run
        </Link>
      </div>
      <p className="honest">Simulated people are not real people.</p>
      <div className="peek" aria-hidden="true">
        {COLOURS.concat(COLOURS, COLOURS.slice(0, 3)).map((c, i) => (
          <i
            key={i}
            className="blob"
            style={
              {
                left: `${i * 8 - 3 + wobble(i) * 3}%`,
                '--s': `clamp(100px, ${9 + wobble(i + 5) * 4}vw, ${130 + wobble(i + 9) * 50}px)`,
                '--c': c,
                '--d0': `${(i * 0.06).toFixed(2)}s`,
              } as CSSProperties
            }
          />
        ))}
      </div>
    </main>
  );
}
